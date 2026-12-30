package com.maravvi.fantasy

import android.content.ActivityNotFoundException
import android.content.Context
import android.net.Uri
import android.util.Base64
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.maravvi.core.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import java.security.MessageDigest
import java.security.SecureRandom

fun json(vararg p: Pair<String, String>) = JsonObject(p.associate { it.first to JsonPrimitive(it.second) })
private fun signedIn(e: JsonElement) = Session.set(AppJson.decodeFromJsonElement(User.serializer(), e.jsonObject.getValue("user")))
private val AUTH_PAGES = setOf("login", "register", "finish", "whatsapp", "signed-in")

/** Where to go once the person is signed in: to the invitation they opened, or to their team. */
private fun Nav.welcome() { val code = Session.invite; if (now.substringBefore('/') in AUTH_PAGES) tab("fantasy"); if (code != null) go("join/$code") }

@Composable
private fun AuthPage(title: String, sub: String, error: String, content: @Composable ColumnScope.() -> Unit) = PlainPage {
    item {
        Column(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Image(painterResource(R.drawable.logo), null, Modifier.size(68.dp)); H(title, 26.sp, Modifier.padding(top = 8.dp), align = TextAlign.Center); Soft(sub, size = 15.sp, align = TextAlign.Center)
        }
        Box1(pad = 16.dp) { content(); if (error.isNotEmpty()) Text(error, Modifier.padding(top = 10.dp), color = pal.down) }
    }
}

@Composable
fun LoginPage(problem: String = "") {
    val n = nav; val go = rememberDoing(); var email by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }; var err by remember { mutableStateOf(PROBLEMS[problem].orEmpty()) }
    val send = { err = ""; go({ err = it }) { signedIn(Net.post("/auth/login", json("email" to email.trim(), "password" to pass))); n.welcome() } }
    AuthPage("Welcome back", "Log in to your account", err) {
        Field("Email", email, type = KeyboardType.Email) { email = it }; Spacer(Modifier.height(8.dp))
        Field("Password", pass, password = true, last = true, onDone = send) { pass = it }
        LinkText("Forgot password?", Modifier.align(Alignment.End)) { n.go("forgot") }
        Btn("Log in", Modifier.fillMaxWidth(), main = true, enabled = email.isNotBlank() && pass.isNotEmpty(), busy = go.busy, onClick = send)
        ServiceButtons("Sign in") { err = it }
        LinkText("New here? Create an account", Modifier.align(Alignment.CenterHorizontally)) { n.go("register") }
    }
}

@Composable
fun RegisterPage() {
    val n = nav; val go = rememberDoing(); var name by remember { mutableStateOf("") }; var email by remember { mutableStateOf("") }; var phone by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }; var err by remember { mutableStateOf("") }
    val send = { err = ""; go({ err = it }) { signedIn(Net.post("/auth/register", json("name" to name.trim(), "email" to email.trim(), "phone" to phone.trim(), "password" to pass))); go.say("Account created. Now pick your squad."); n.welcome(); if (Session.invite == null) n.go("create") } }
    AuthPage("Create your account", "Join the Malawi fantasy football game. It is free.", err) {
        Field("Full name", name) { name = it }; Spacer(Modifier.height(8.dp)); Field("Email", email, type = KeyboardType.Email) { email = it }; Spacer(Modifier.height(8.dp))
        Field("Phone (optional)", phone, hint = "+265…", type = KeyboardType.Phone) { phone = it }; Spacer(Modifier.height(8.dp))
        Field("Password, at least 8 characters", pass, password = true, last = true, onDone = send) { pass = it }; Spacer(Modifier.height(14.dp))
        Btn("Create account", Modifier.fillMaxWidth(), main = true, enabled = name.isNotBlank() && email.isNotBlank() && pass.length >= 8, busy = go.busy, onClick = send)
        AcceptTerms()
        ServiceButtons("Sign up") { err = it }
        LinkText("Already have an account? Log in", Modifier.align(Alignment.CenterHorizontally)) { n.go("login") }
    }
}

@Composable
fun ForgotPage() {
    val go = rememberDoing(); var email by remember { mutableStateOf("") }; var err by remember { mutableStateOf("") }; var done by remember { mutableStateOf("") }
    val send = { err = ""; go({ err = it }) { done = (Net.post("/auth/forgot", json("email" to email.trim())).jsonObject["message"] as? JsonPrimitive)?.contentOrNull ?: "Check your email." } }
    AuthPage("Forgot password", "We will email you a link to set a new one", err) {
        if (done.isNotEmpty()) { Text(done); return@AuthPage }
        Field("Email", email, type = KeyboardType.Email, last = true, onDone = send) { email = it }; Spacer(Modifier.height(14.dp))
        Btn("Send reset link", Modifier.fillMaxWidth(), main = true, enabled = email.isNotBlank(), busy = go.busy, onClick = send)
    }
}

@Composable
fun ResetPage(token: String) {
    val n = nav; val go = rememberDoing(); var pass by remember { mutableStateOf("") }; var err by remember { mutableStateOf("") }
    val send = { err = ""; go({ err = it }) { Net.post("/auth/reset", json("token" to token, "password" to pass)); go.say("Password updated. Log in with it now."); n.swap("login") } }
    AuthPage("Set a new password", "Choose at least 8 characters", err) {
        Field("New password", pass, password = true, last = true, onDone = send) { pass = it }; Spacer(Modifier.height(14.dp))
        Btn("Save password", Modifier.fillMaxWidth(), main = true, enabled = pass.length >= 8, busy = go.busy, onClick = send)
    }
}

/* ---------- Google, Facebook, X, Apple, WhatsApp and Telegram ---------- */

private val SERVICES = mapOf(
    "google" to ("Google" to R.drawable.ic_svc_google), "facebook" to ("Facebook" to R.drawable.ic_svc_facebook), "x" to ("X" to R.drawable.ic_svc_x),
    "apple" to ("Apple" to R.drawable.ic_svc_apple), "whatsapp" to ("WhatsApp" to R.drawable.ic_svc_whatsapp), "telegram" to ("Telegram" to R.drawable.ic_svc_telegram),
)
private val PROBLEMS = mapOf(
    "cancelled" to "Sign-in was cancelled.", "expired" to "That sign-in took too long or was already used. Try again.", "failed" to "That service could not sign you in just now. Try again, or use another way.",
    "retired" to "This email has already been used for an account and cannot be registered again.",
)

/** What the server still needs before it can sign the person in: "details" (name and email) or "password" (of the account that has the email). */
@Serializable data class Pending(val pending: String, val need: String, val service: String = "", val name: String = "", val email: String = "")
private var pending by mutableStateOf<Pending?>(null)

/** The server's answer to any of the services: signed in, or one more step. */
private fun Nav.after(e: JsonElement, say: (String) -> Unit) {
    val o = e.jsonObject
    if ("need" in o) { pending = AppJson.decodeFromJsonElement(Pending.serializer(), o); if (now.substringBefore('/') in AUTH_PAGES) swap("finish") else go("finish"); return }
    pending = null; signedIn(e)
    val created = (o["created"] as? JsonPrimitive)?.booleanOrNull == true
    welcome(); if (created) { say("Account created. Now pick your squad."); if (Session.invite == null) go("create") }
}

/** Only the services that the server has set up. */
@Composable
private fun ServiceButtons(verb: String, onError: (String) -> Unit) {
    val on = rememberRes<AuthConfig>("/auth/config").data?.services.orEmpty().filter { it in SERVICES }
    if (on.isEmpty()) return
    val n = nav; val ctx = LocalContext.current; val go = rememberDoing()
    Row(Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Box(Modifier.weight(1f)) { Line() }; Soft("or"); Box(Modifier.weight(1f)) { Line() } }
    on.forEach { id ->
        val (name, icon) = SERVICES.getValue(id)
        OutlinedButton({
            onError("")
            when (id) {
                "whatsapp" -> n.go("whatsapp")
                "google" -> go(onError) { googleSignIn(ctx)?.let { t -> n.after(Net.post("/auth/google", JsonObject(mapOf("credential" to JsonPrimitive(t), "steps" to JsonPrimitive(true)))), go::say) } }
                else -> openService(ctx, id)
            }
        }, Modifier.fillMaxWidth().padding(top = 8.dp).heightIn(min = 46.dp), enabled = !go.busy, border = BorderStroke(1.dp, pal.soft), colors = ButtonDefaults.outlinedButtonColors(contentColor = pal.ink)) {
            Image(painterResource(icon), null, Modifier.size(20.dp)); Spacer(Modifier.width(10.dp)); Text("$verb with $name", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        }
    }
}

private fun random() = ByteArray(32).also { SecureRandom().nextBytes(it) }.let(::code64)
private fun code64(b: ByteArray) = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

/**
 * The service's own sign-in page, in a secure tab over the app. The services do not allow sign-in pages inside an app's own screens.
 * The server then opens com.maravvi.fantasy://signed-in with a ticket, which only works together with the secret kept here.
 */
private fun openService(ctx: Context, id: String) {
    val secret = random()
    Net.prefs.edit().putString("sign_in", secret).apply()
    val url = "${Net.base}/api/auth/social/$id/start?app=${code64(MessageDigest.getInstance("SHA-256").digest(secret.toByteArray()))}"
    val tab = CustomTabsIntent.Builder().setShowTitle(true).build()
    tab.intent.setPackage(CustomTabsClient.getPackageName(ctx, listOf("com.android.chrome")))      // the person's own browser, or else Chrome, without asking which
    try { tab.launchUrl(ctx, Uri.parse(url)) } catch (e: ActivityNotFoundException) { toast(ctx, "This phone has no browser to open the sign-in page with. Use your email and password.") }
}

/** Android's own account chooser. Null when the person closed it, or when the chooser is not available and Google's page opens instead. */
private suspend fun googleSignIn(ctx: Context): String? {
    val clientId = Net.fetch<AuthConfig>("/auth/config").googleClientId.orEmpty()
    try {
        val c = CredentialManager.create(ctx).getCredential(ctx, GetCredentialRequest.Builder().addCredentialOption(GetSignInWithGoogleOption.Builder(clientId).build()).build()).credential
        if (c is CustomCredential && c.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) return GoogleIdTokenCredential.createFrom(c.data).idToken
    } catch (e: GetCredentialCancellationException) { return null } catch (e: GetCredentialException) { /* below */ }
    openService(ctx, "google"); return null
}

/** Back from a service's page, with a ticket or with what went wrong. */
@Composable
fun SignedInPage(ticket: String) {
    val n = nav; val go = rememberDoing()
    LaunchedEffect(ticket) {
        val secret = Net.prefs.getString("sign_in", null).orEmpty(); Net.prefs.edit().remove("sign_in").apply()
        go({ if (Session.me == null) n.swap("login/expired") }) { n.after(Net.post("/auth/social/ticket", json("ticket" to ticket, "verifier" to secret)), go::say) }
    }
    AuthPage("Signing you in", "One moment", "") { CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally)) }
}

@Composable
fun FinishPage() {
    val n = nav; val p = pending; val go = rememberDoing()
    if (p == null) { LaunchedEffect(Unit) { n.swap("login") }; return }
    var name by remember(p) { mutableStateOf(p.name) }; var email by remember(p) { mutableStateOf(p.email) }; var pass by remember(p) { mutableStateOf("") }; var err by remember(p) { mutableStateOf("") }
    val send = { err = ""; go({ err = it }) { n.after(Net.post("/auth/social/finish", json("pending" to p.pending, "name" to name.trim(), "email" to email.trim(), "password" to pass)), go::say) } }
    if (p.need == "password") AuthPage("You already have an account", "${p.email} is already registered. Enter its password once to connect ${p.service}.", err) {
        Field("Password", pass, password = true, last = true, onDone = send) { pass = it }; Spacer(Modifier.height(14.dp))
        Btn("Connect and log in", Modifier.fillMaxWidth(), main = true, enabled = pass.isNotEmpty(), busy = go.busy, onClick = send)
        LinkText("No password, or forgot it? Set one by email", Modifier.align(Alignment.CenterHorizontally)) { n.go("forgot") }
    } else AuthPage("Almost done", "${p.service} did not give us everything your account needs.", err) {
        Field("Full name", name, last = p.email.isNotEmpty(), onDone = send) { name = it }; Spacer(Modifier.height(8.dp))
        if (p.email.isEmpty()) Field("Email", email, type = KeyboardType.Email, last = true, onDone = send) { email = it } else Soft("Email: ${p.email}", size = 14.sp)
        Spacer(Modifier.height(14.dp))
        Btn("Create account", Modifier.fillMaxWidth(), main = true, enabled = name.isNotBlank() && email.isNotBlank(), busy = go.busy, onClick = send)
        AcceptTerms()
        if (p.email.isEmpty()) Soft("Already have an account? Enter its email to connect it.", Modifier.fillMaxWidth().padding(top = 10.dp), align = TextAlign.Center)
    }
}

@Composable
private fun ColumnScope.AcceptTerms() {
    val ctx = LocalContext.current
    Soft("By creating an account you accept the terms and the privacy notice.", Modifier.fillMaxWidth().padding(top = 10.dp), align = TextAlign.Center)
    Row(Modifier.align(Alignment.CenterHorizontally)) { LinkText("Terms") { openLink(ctx, "$SITE/terms") }; LinkText("Privacy notice") { openLink(ctx, "$SITE/privacy") } }
}

@Serializable data class WhatsAppStart(val id: String, val link: String, val at: Long = 0)

/** The person sends us a message, and we answer with a code. Kept on the phone, because Android may close the app while WhatsApp is open. */
@Composable
fun WhatsAppPage() {
    val n = nav; val ctx = LocalContext.current; val go = rememberDoing(); var err by remember { mutableStateOf("") }; var code by remember { mutableStateOf("") }; var turn by remember { mutableIntStateOf(0) }
    fun save(w: WhatsAppStart?) = Net.prefs.edit().putString("whatsapp", w?.let { AppJson.encodeToString(WhatsAppStart.serializer(), it) }).apply()
    var w by remember { mutableStateOf(Net.prefs.getString("whatsapp", null)?.let { runCatching { AppJson.decodeFromString(WhatsAppStart.serializer(), it) }.getOrNull() }?.takeIf { System.currentTimeMillis() - it.at < 14 * 60_000 }) }
    LaunchedEffect(turn) { if (w == null) go({ err = it }) { w = AppJson.decodeFromJsonElement(WhatsAppStart.serializer(), Net.post("/auth/whatsapp/start")).copy(at = System.currentTimeMillis()).also(::save) } }
    val send = { err = ""; go({ err = it }) {
        val e = try { Net.post("/auth/whatsapp/verify", json("id" to w!!.id, "code" to code)) } catch (x: ApiError) { if (x.status == 410) save(null); throw x }
        save(null); n.after(e, go::say)
    } }
    AuthPage("Continue with WhatsApp", "We confirm it is you with a code", err) {
        Text("1. Open WhatsApp and send the message that is ready there.\n2. We answer with a 6-digit code.\n3. Come back here and type it."); Spacer(Modifier.height(12.dp))
        Btn("Open WhatsApp", Modifier.fillMaxWidth(), enabled = w != null) { openLink(ctx, w!!.link) }; Spacer(Modifier.height(14.dp))
        Field("Code", code, type = KeyboardType.Number, last = true, onDone = send) { code = it.filter(Char::isDigit).take(6) }; Spacer(Modifier.height(14.dp))
        Btn("Continue", Modifier.fillMaxWidth(), main = true, enabled = w != null && code.length == 6, busy = go.busy, onClick = send)
        LinkText("Start again", Modifier.align(Alignment.CenterHorizontally)) { save(null); w = null; code = ""; err = ""; turn++ }
    }
}

/* ---------- My account ---------- */

@Composable
fun ProfilePage() {
    val me = Session.me ?: return; val n = nav; val go = rememberDoing(); val entry = LocalTeam.current?.data?.entry
    var name by remember(me) { mutableStateOf(me.name) }; var phone by remember(me) { mutableStateOf(me.phone.orEmpty()) }; var team by remember(entry?.team_name) { mutableStateOf(entry?.team_name.orEmpty()) }
    var old by remember { mutableStateOf("") }; var new by remember { mutableStateOf("") }
    PlainPage {
        item {
            Head("Details"); Box1(pad = 16.dp) {
                Field("Name", name) { name = it }; Spacer(Modifier.height(8.dp)); Field("Phone", phone, type = KeyboardType.Phone, last = true) { phone = it }; Soft("Email: ${me.email}", Modifier.padding(vertical = 10.dp), 14.sp)
                Btn("Save", main = true, enabled = name.isNotBlank(), busy = go.busy) { go { Net.send("PUT", "/auth/profile", json("name" to name.trim(), "phone" to phone.trim())); Session.check(); go.say("Saved.") } }
            }
        }
        if (entry != null) item {
            Head("Team name"); Box1(pad = 16.dp) { Field("Team name", team, last = true) { team = it.take(30) }; Spacer(Modifier.height(10.dp)); Btn("Rename team", main = true, enabled = team.isNotBlank() && team != entry.team_name, busy = go.busy) { go { Net.send("PUT", "/my-team/name", json("team_name" to team.trim())); Session.turn++; go.say("Team renamed.") } } }
        }
        item {
            Head("Change password"); Box1(pad = 16.dp) {
                Field("Current password", old, password = true) { old = it }; Spacer(Modifier.height(8.dp)); Field("New password, at least 8 characters", new, password = true, last = true) { new = it }; Spacer(Modifier.height(10.dp))
                Btn("Change password", main = true, enabled = old.isNotEmpty() && new.length >= 8, busy = go.busy) { go { Net.send("PUT", "/auth/profile", json("current_password" to old, "new_password" to new)); old = ""; new = ""; go.say("Password changed.") } }
            }
            Spacer(Modifier.height(20.dp)); Btn("Log out", Modifier.fillMaxWidth(), busy = go.busy) { go { Session.logout(); n.tab("") } }
            Head("Delete account"); val ctx = LocalContext.current
            Box1(pad = 16.dp) {
                Soft("Removes your details, your sign-in services and your team for good. The page tells you how to ask for it and what is kept.", size = 14.sp); Spacer(Modifier.height(10.dp))
                Btn("Delete my account", Modifier.fillMaxWidth()) { openLink(ctx, "$SITE/privacy#delete") }
            }
        }
    }
}
