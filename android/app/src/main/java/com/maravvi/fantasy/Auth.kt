package com.maravvi.fantasy

import android.content.Context
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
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
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject

fun json(vararg p: Pair<String, String>) = JsonObject(p.associate { it.first to JsonPrimitive(it.second) })
private fun signedIn(e: JsonElement) = Session.set(AppJson.decodeFromJsonElement(User.serializer(), e.jsonObject.getValue("user")))

/** Where to go once the person is signed in: to the invitation they opened, or to their team. */
private fun Nav.welcome() { val code = Session.invite; if (now.substringBefore('/') in setOf("login", "register")) tab("fantasy"); if (code != null) go("join/$code") }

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
fun LoginPage() {
    val n = nav; val go = rememberDoing(); var email by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }; var err by remember { mutableStateOf("") }
    val send = { err = ""; go({ err = it }) { signedIn(Net.post("/auth/login", json("email" to email.trim(), "password" to pass))); n.welcome() } }
    AuthPage("Welcome back", "Log in to your account", err) {
        Field("Email", email, type = KeyboardType.Email) { email = it }; Spacer(Modifier.height(8.dp))
        Field("Password", pass, password = true, last = true, onDone = send) { pass = it }
        LinkText("Forgot password?", Modifier.align(Alignment.End)) { n.go("forgot") }
        Btn("Log in", Modifier.fillMaxWidth(), main = true, enabled = email.isNotBlank() && pass.isNotEmpty(), busy = go.busy, onClick = send)
        GoogleButton { err = it }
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
        GoogleButton { err = it }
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

/* ---------- Google ---------- */

/** Shown only when the server has Google sign-in turned on. */
@Composable
private fun GoogleButton(onError: (String) -> Unit) {
    val id = rememberRes<AuthConfig>("/auth/config").data?.googleClientId ?: return
    val n = nav; val ctx = LocalContext.current; val go = rememberDoing()
    Btn("Continue with Google", Modifier.fillMaxWidth().padding(top = 10.dp), busy = go.busy) {
        onError(""); go(onError) { val t = googleToken(ctx, id) ?: return@go; signedIn(Net.post("/auth/google", json("credential" to t))); n.welcome() }
    }
}

/** Android's own account chooser. Null when the person closed it. */
private suspend fun googleToken(ctx: Context, clientId: String): String? {
    try {
        val c = CredentialManager.create(ctx).getCredential(ctx, GetCredentialRequest.Builder().addCredentialOption(GetSignInWithGoogleOption.Builder(clientId).build()).build()).credential
        if (c is CustomCredential && c.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) return GoogleIdTokenCredential.createFrom(c.data).idToken
    } catch (e: GetCredentialCancellationException) { return null } catch (e: GetCredentialException) { /* below */ }
    throw ApiError("Google sign-in is not available on this phone yet. Use your email and password. If your account was made with Google, tap “Forgot password?” to set one.", -1)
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
        }
    }
}
