package com.maravvi.fantasy

import android.app.Application
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.maravvi.core.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

class FantasyApp : Application() {
    override fun onCreate() { super.onCreate(); Net.init(this, BuildConfig.SERVER); Session.start() }
}

/** Who is signed in. The server signs a person out after a few minutes without use, so the app says when it is being used. */
object Session {
    var me by mutableStateOf<User?>(null)
    /** Goes up when the person changed something, so every page reads it again. */
    var turn by mutableIntStateOf(0)
    /** Set when the server ended the session, until the person has been told. */
    var ended by mutableStateOf(false)
    private var touched = System.currentTimeMillis()
    private var pinged = 0L

    /** A league invitation that was opened before the person had an account or a team. */
    var invite: String?
        get() = Net.prefs.getString("invite", null)
        set(v) = Net.prefs.edit().putString("invite", v).apply()

    fun start() {
        me = Net.prefs.getString("me", null)?.let { runCatching { AppJson.decodeFromString(User.serializer(), it) }.getOrNull() }
        Net.headers = { if (System.currentTimeMillis() - touched < 60_000) mapOf("X-Active" to "1") else emptyMap() }
        Net.onError = { e -> if (e.status == 401 && e.message == "Please log in.") Handler(Looper.getMainLooper()).post { if (me != null) { leave(); ended = true } } }
    }

    fun touch(): Boolean { touched = System.currentTimeMillis(); return (me != null && touched - pinged > 60_000).also { if (it) pinged = touched } }

    fun set(u: User) {
        if (me?.id != u.id) { Net.forgetPages(); Draft.clear(); turn++ }
        me = u; ended = false; pinged = System.currentTimeMillis()
        Net.prefs.edit().putString("me", AppJson.encodeToString(User.serializer(), u)).apply()
    }

    private fun leave() { me = null; Net.forget(); Draft.clear(); Net.prefs.edit().remove("me").apply(); turn++ }

    /** Ask the server who is signed in. */
    suspend fun check() {
        val m = runCatching { Net.fetch<Me>("/auth/me", false) }.getOrNull() ?: return
        if (m.user != null) set(m.user) else if (me != null) { leave(); ended = true }
    }

    suspend fun logout() { runCatching { Net.post("/auth/logout") }; leave() }
}

class MainActivity : ComponentActivity() {
    private var asked by mutableStateOf<String?>(null)
    private var ping by mutableIntStateOf(0)

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        enableEdgeToEdge(SystemBarStyle.dark(Color.Transparent.toArgb()), SystemBarStyle.dark(Color.Transparent.toArgb()))
        val first = if (state == null) route(intent) else null
        setContent { LaunchedEffect(ping) { if (ping > 0) Session.check() }; FantasyRoot(first ?: Nav.HOME, asked) { asked = null } }
    }

    override fun onNewIntent(i: Intent) { super.onNewIntent(i); setIntent(i); asked = route(i) }
    override fun onUserInteraction() { super.onUserInteraction(); if (Session.touch()) ping++ }

    /** Shortcuts and shared links open the page they name: /join/CODE, /reveal/12 and the website's own /#/league/3. */
    private fun route(i: Intent?): String? {
        i?.data?.takeIf { it.scheme == BuildConfig.APPLICATION_ID && it.host == "signed-in" }?.let { d -> return d.getQueryParameter("ticket")?.let { "signed-in/$it" } ?: "login/${d.getQueryParameter("error")}" }
        val u = i?.data?.takeIf { it.host == "fantasy.maravvi.com" } ?: return null
        return (u.fragment?.takeIf { it.startsWith("/") } ?: u.path.orEmpty()).trim('/').replace(Regex("^reveal/"), "reveals/")
    }
}

val Night = Palette(
    bg = Color(0xFF08142B), card = Color(0xFF0F2142), card2 = Color(0xFF152B55), ink = Color(0xFFEEF3FB), soft = Color(0xFF9DB0D0), line = Color(0xFF22365F), link = Color(0xFF7FB6FF),
    brand = Color(0xFF050E22), board = Color(0xFF0A1A3A), main = Color(0xFF1F6FE5), onMain = Color.White, chipOn = Color.White, onChip = Color(0xFF0A1630), live = Color(0xFFFF9AA8), tint = Color(0xFF152B55),
    win = Color(0xFF0E8F59), draw = Color(0xFF64748B), loss = Color(0xFFD6293E), home = Color(0xFF257DE0), away = Color(0xFFF47230), up = Color(0xFF6EE7B7), down = Color(0xFFFF9AA8),
    nav = Color(0xFF050E22), navOn = Color.White, dark = true, hero = Brush.linearGradient(listOf(Color(0xFF1F6FE5), Color(0xFF1282AF), Color(0xFF0C8A65))),
)

val LocalBoot = staticCompositionLocalOf<Boot> { error("no boot") }
/** The clubs, players and gameweeks as last sent by the server. */
val boot: Boot @Composable get() = LocalBoot.current
val LocalFixtures = staticCompositionLocalOf<Res<List<Fixture>>> { error("no fixtures") }
val LocalTeam = staticCompositionLocalOf<Res<MyTeam>?> { null }
/** Goes up each time the pages should be read again. */
val LocalTick = staticCompositionLocalOf { 0 }

private val TITLES = mapOf(
    "login" to "Log in", "register" to "Create account", "finish" to "Create account", "whatsapp" to "WhatsApp", "signed-in" to "Log in", "forgot" to "Forgot password", "reset" to "New password", "create" to "Pick your squad", "team" to "Pick Team", "transfers" to "Transfers", "points" to "Points", "history" to "Gameweek history",
    "leagues" to "Leagues", "league" to "League", "join" to "League invite", "profile" to "My account", "rules" to "Rules and scoring", "about" to "About", "prices" to "Price changes", "reveals" to "Price reveals", "news" to "News", "fixtures" to "Fixtures",
    "results" to "Results", "table" to "Log table", "match" to "Match", "fdr" to "Fixture difficulty", "seasons" to "Past seasons", "wrapped" to "Season Wrapped", "player" to "Player",
)
private val ROOTS = setOf("", "fantasy", "season", "stats")

@Composable
fun FantasyRoot(first: String, asked: String? = null, onAsked: () -> Unit = {}) {
    CoreTheme(Night, FontFamily.Default) {
        val n = rememberNav(first); val ctx = LocalContext.current
        var beat by remember { mutableIntStateOf(0) }
        LaunchedEffect(asked) { if (asked != null) { n.go(asked); onAsked() } }
        LaunchedEffect(Session.ended) { if (Session.ended) { toast(ctx, "You were logged out because the app was not used for a while. Log in again."); Session.ended = false } }
        val tick = beat + Session.turn
        val data = rememberRes<Boot>("/bootstrap", tick)
        val fixtures = rememberRes<List<Fixture>>("/fixtures", tick)
        val team = if (Session.me != null) rememberRes<MyTeam>("/my-team", tick) else null
        Beat(fixtures.data.orEmpty().any { it.state() == State.LIVE || it.state() == State.AWAITING }) { beat++ }
        CompositionLocalProvider(LocalNav provides n, LocalFixtures provides fixtures, LocalTeam provides team, LocalTick provides tick) {
            val root = n.now.substringBefore('/')
            val tab = when (root) { "", "news", "reveals" -> ""; "season", "fixtures", "results", "table", "match", "seasons" -> "season"; "stats", "player", "fdr" -> "stats"; else -> "fantasy" }
            Column(Modifier.fillMaxSize().background(pal.bg)) {
                TopBar(TITLES[root] ?: "Maravvi Fantasy", if (root in ROOTS) "FDH Bank Premiership" else "", root !in ROOTS, { Image(painterResource(R.drawable.logo), null, Modifier.size(34.dp)) }) {
                    if (root in ROOTS) IconButton({ n.go(if (Session.me != null) "profile" else "login") }) { Icon(Icons.person, if (Session.me != null) "My account" else "Log in") }
                }
                Box(Modifier.weight(1f).windowInsetsPadding(WindowInsets.displayCutout.union(WindowInsets.navigationBars).only(WindowInsetsSides.Horizontal))) {
                    val b = data.data
                    if (b == null) DataPage(data) {} else CompositionLocalProvider(LocalBoot provides b) { Pages(n) { a -> FantasyPage(a) } }
                }
                BottomBar(listOf(BarItem("", "Latest", Icons.news), BarItem("fantasy", "Fantasy", Icons.shirt), BarItem("season", "Season", Icons.cup), BarItem("stats", "Stats", Icons.stats)), tab) { n.tab(it) }
            }
        }
    }
}

private val NEED_LOGIN = setOf("fantasy", "create", "team", "transfers", "leagues", "league", "profile", "history")

@Composable
private fun FantasyPage(a: List<String>) {
    val x = a.getOrNull(1).orEmpty(); val y = a.getOrNull(2)?.toIntOrNull(); val id = x.toIntOrNull()
    if (Session.me == null && (a[0] in NEED_LOGIN && !(a[0] == "history" && id != null) && !(a[0] == "league" && x == "overall") || a[0] == "points" && id == null)) { LoginPage(); return }
    when (a[0]) {
        "login" -> if (Session.me == null) LoginPage(x) else HubPage()
        "register" -> if (Session.me == null) RegisterPage() else HubPage()
        "signed-in" -> SignedInPage(x)
        "finish" -> if (Session.me == null) FinishPage() else HubPage()
        "whatsapp" -> if (Session.me == null) WhatsAppPage() else HubPage()
        "forgot" -> ForgotPage()
        "reset" -> ResetPage(x)
        "fantasy" -> HubPage()
        "create" -> CreatePage()
        "team" -> TeamPage()
        "transfers" -> TransfersPage()
        "points" -> PointsScreen(id ?: Session.me!!.id, y)
        "history" -> HistoryPage(id ?: Session.me!!.id)
        "leagues" -> LeaguesPage()
        "league" -> LeagueScreen(x, y ?: 1)
        "join" -> JoinPage(x)
        "profile" -> ProfilePage()
        "rules" -> RulesPage()
        "about" -> AboutPage()
        "prices" -> PricesPage()
        "reveals" -> RevealsPage(id)
        "news" -> NewsPage(id ?: 0)
        "season" -> SeasonPage()
        "fixtures" -> FixturesPage(id)
        "results" -> ResultsPage(x.removePrefix("club-").toIntOrNull())
        "table" -> TablePage()
        "match" -> MatchScreen(id ?: 0)
        "fdr" -> FdrPage()
        "stats" -> StatsPage(x.ifEmpty { "leaders" }, y)
        "seasons" -> SeasonsPage()
        "wrapped" -> WrappedPage()
        "player" -> PlayerScreen(id ?: 0)
        else -> LatestPage()
    }
}

/** Reads the pages again while the app is on the screen: every 30 seconds during matches, every 5 minutes otherwise. */
@Composable
private fun Beat(live: Boolean, onBeat: () -> Unit) {
    val owner = LocalLifecycleOwner.current; val beat by rememberUpdatedState(onBeat); val fast by rememberUpdatedState(live)
    LaunchedEffect(owner) {
        var first = true
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            Session.touch(); Session.check()
            if (!first) beat()
            first = false
            var waited = 0
            while (isActive) { delay(30_000); waited += 30; if (fast || waited >= 300) { waited = 0; beat() } }
        }
    }
}
