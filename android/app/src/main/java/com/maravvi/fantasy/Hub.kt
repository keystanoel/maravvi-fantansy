package com.maravvi.fantasy

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject

/** Shown while the person's team loads. */
@Composable
fun WithTeam(content: @Composable (MyTeam) -> Unit) { val r = LocalTeam.current ?: return; val t = r.data; if (t == null) DataPage(r) {} else content(t) }

@Composable
fun HubPage() {
    val res = LocalTeam.current ?: return; val b = boot; val n = nav; val me = Session.me ?: return; val tick = LocalTick.current; val go = rememberDoing()
    val stats = rememberRes<Stats>("/stats", tick); val leagues = rememberRes<List<League>>("/leagues", tick)
    val e = res.data?.entry
    val last = if (e == null) null else b.gameweeks.lastOrNull { millis(it.deadline) <= System.currentTimeMillis() && it.number >= e.first_gw }
    val points = if (last != null) rememberRes<PointsPage>("/points/${me.id}/${last.number}", tick).data else null
    DataPage(res, onPull = { Session.turn++ }) { t ->
        val next = b.nextGw
        item {
            Hero {
                if (e == null) {
                    H("Welcome, ${me.name.substringBefore(' ')}!", 25.sp); Text("Pick 15 players to enter the game.", Modifier.padding(vertical = 8.dp)); if (next != null) Text("${next.name} deadline: ${deadlineText(next.deadline)}", Modifier.padding(bottom = 12.dp))
                    WhiteBtn("Pick your squad", icon = Icons.shirt) { n.go("create") }; return@Hero
                }
                Row(Modifier.fillMaxWidth().clickable { n.go("points") }, Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    Box(Modifier.size(50.dp).clip(RoundedCornerShape(13.dp)).background(Color(0x33FFFFFF)), Alignment.Center) { H(e.team_name.split(' ').filter { it.isNotEmpty() }.take(2).joinToString("") { it.take(1) }.uppercase(), 20.sp) }
                    Column(Modifier.weight(1f)) { H(e.team_name, 23.sp, lines = 2); Text(me.name) }; Text("→", fontSize = 22.sp)
                }
                if (last != null) {
                    val top = stats.data?.gwWinners?.find { it.gw == last.number }
                    HeroLine(); Text(last.name, Modifier.fillMaxWidth(), fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                    Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.Bottom) {
                        Figure(last.avg?.let { num(it) } ?: "–", "Average", 26); Figure(points?.points?.toString() ?: "–", "Your points", 46) { n.go("points/${me.id}/${last.number}") }
                        Figure((last.highest ?: top?.points)?.toString() ?: "–", "Highest", 26, if (top != null) ({ n.go("points/${top.user_id}/${last.number}") }) else null)
                    }
                }
                HeroLine()
                if (next != null) {
                    Text(next.name, Modifier.fillMaxWidth(), fontWeight = FontWeight.Bold, textAlign = TextAlign.Center); Text("Deadline: ${deadlineText(next.deadline)}", Modifier.fillMaxWidth().padding(vertical = 6.dp), textAlign = TextAlign.Center); Countdown(next.deadline); Spacer(Modifier.height(14.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { WhiteBtn("Pick Team", Modifier.weight(1f), Icons.shirt) { n.go("team") }; WhiteBtn("Transfers", Modifier.weight(1f), Icons.swap) { n.go("transfers") } }
                } else { Text("The season has finished", Modifier.fillMaxWidth(), textAlign = TextAlign.Center); if (b.seasonComplete) { Spacer(Modifier.height(10.dp)); WhiteBtn("🎁 Open your Season Wrapped") { n.go("wrapped") } } }
                Text("Total ${plural(e.total_points, "point")} · rank ${"%,d".format(e.overall_rank)} of ${"%,d".format(b.totalTeams)}", Modifier.fillMaxWidth().padding(top = 14.dp), textAlign = TextAlign.Center, fontSize = 14.sp)
            }
        }
        if (e == null) item { LastSeason() }
        if (e != null) item { Menu("Leagues", listOf(Triple("Overall", "Rank ${"%,d".format(e.overall_rank)} of ${"%,d".format(b.totalTeams)}", "league/overall")) + leagues.data.orEmpty().map { Triple(it.name, "Rank ${it.my_rank ?: "–"} of ${it.members}", "league/${it.id}") } + Triple("Create or join a league", "", "leagues")) }
        item {
            Menu("The game", listOfNotNull(if (b.seasonComplete) Triple("🎁 Season Wrapped", "Your season in review", "wrapped") else null, Triple("Fixtures", "", "fixtures"), Triple("Price changes", "", "prices"), Triple("Fixture Difficulty Rating", "", "fdr"), Triple("Player statistics", "", "stats/players"), Triple("Team of the Week", "", "stats/dream"),
                if (e != null) Triple("Gameweek history", "", "history") else null, Triple("Rules and scoring", "", "rules"), Triple("About this app", "", "about")))
            Menu("Account", listOf(Triple("My account", me.email, "profile"))); Spacer(Modifier.height(12.dp)); Btn("Log out", Modifier.fillMaxWidth(), busy = go.busy) { go { Session.logout(); n.tab("") } }
        }
    }
}

@Composable
fun RowScope.Figure(v: String, label: String, size: Int, onClick: (() -> Unit)? = null) =
    Column(Modifier.weight(1f).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier), horizontalAlignment = Alignment.CenterHorizontally) { H(v, size.sp); Text(label + if (onClick != null) " →" else "", fontSize = 13.sp, lineHeight = 17.sp) }

@Composable
private fun LastSeason() {
    val n = nav; val s = rememberRes<List<Season>>("/seasons").data?.firstOrNull { it.mine != null } ?: return; val m = s.mine!!
    Head("Last season"); Nums(listOfNotNull("${m.points}" to "Points", "${m.rank} of ${s.managers}" to "Final rank", m.best_points?.let { "$it" to "Best gameweek" }), 3); LinkText("See your points by gameweek") { n.go("seasons") }
}

/* ---------- Leagues ---------- */

@Composable
fun LeaguesPage() {
    val b = boot; val n = nav; val go = rememberDoing(); val ctx = LocalContext.current; val res = rememberRes<List<League>>("/leagues", LocalTick.current); val e = LocalTeam.current?.data?.entry
    var code by remember { mutableStateOf("") }; var name by remember { mutableStateOf("") }; val starts = b.gameweeks.filter { !it.is_finished }.map { it.number to it.name }.let { if (it.none { x -> x.first == 1 }) it + (1 to "Gameweek 1 (whole season)") else it }
    var start by remember { mutableStateOf(b.next ?: b.current ?: 1) }; var made by remember { mutableStateOf<League?>(null) }
    DataPage(res) { l ->
        item {
            Rows(listOf(League("overall", "Overall", members = b.totalTeams, my_rank = e?.overall_rank)) + l) { x -> Item({ n.go("league/${x.id}") }) { Column(Modifier.weight(1f)) { B(x.name); Soft(listOfNotNull(plural(x.members, "team"), x.code?.let { "code $it" }).joinToString(" · ")) }; Column(horizontalAlignment = Alignment.CenterHorizontally) { H("${x.my_rank ?: "–"}", 20.sp); Soft("your rank", size = 11.sp) } } }
            Head("Join a league"); Box1(pad = 14.dp) { Field("League code", code, last = true) { code = it.uppercase().take(12) }; Spacer(Modifier.height(10.dp)); Btn("Join", main = true, enabled = code.isNotBlank(), busy = go.busy) { go { val r = Net.post("/leagues/join", json("code" to code.trim())); Session.turn++; val x = AppJson.decodeFromJsonElement(League.serializer(), r.jsonObject.getValue("league")); go.say("Joined ${x.name}."); n.go("league/${x.id}") } } }
            Head("Create a league"); Box1(pad = 14.dp) {
                Soft("Invite friends with the code you will get."); Spacer(Modifier.height(8.dp)); Field("League name", name, last = true) { name = it.take(40) }; Soft("Scoring starts from", Modifier.padding(top = 10.dp, bottom = 4.dp)); Pick(starts, start, Modifier.fillMaxWidth(), "Scoring starts from") { start = it }; Spacer(Modifier.height(12.dp))
                Btn("Create league", main = true, enabled = name.isNotBlank(), busy = go.busy) { go { made = AppJson.decodeFromJsonElement(League.serializer(), Net.post("/leagues", kotlinx.serialization.json.JsonObject(mapOf("name" to JsonPrimitive(name.trim()), "start_gw" to JsonPrimitive(start))))); name = ""; Session.turn++ } }
            }
        }
    }
    made?.let { x -> Sheet({ made = null }) { close -> Column(Modifier.fillMaxWidth().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) { H("League created", 23.sp); Text("Share this code so friends can join ${x.name}:", Modifier.padding(vertical = 10.dp), textAlign = TextAlign.Center); H(x.code.orEmpty(), 36.sp); Spacer(Modifier.height(14.dp)); Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Btn("Share invite", Modifier.weight(1f), main = true, icon = Icons.share) { invite(ctx, x) }; Btn("Open league", Modifier.weight(1f)) { close(); n.go("league/${x.id}") } } } } }
}

private fun invite(ctx: android.content.Context, l: League) = shareText(ctx, "Join my Maravvi Fantasy league \"${l.name}\" with the code ${l.code}. Tap to join: $SITE/join/${l.code}")

@Composable
fun LeagueScreen(id: String, page: Int) {
    val b = boot; val n = nav; val ctx = LocalContext.current; val me = Session.me?.id; val go = rememberDoing(); val tick = LocalTick.current; val tint = pal.tint
    val res = rememberRes<LeaguePage>("/leagues/$id?page=$page", tick); val stats = if (id == "overall" && page == 1) rememberRes<Stats>("/stats", tick).data else null
    var ask by remember { mutableStateOf<String?>(null) }; var out by remember { mutableStateOf<Standing?>(null) }
    DataPage(res) { d ->
        val l = d.league; val owner = me != null && l.owner_id == me
        item {
            H(l.name, 26.sp); Soft("Scoring from Gameweek ${l.start_gw}" + (l.code?.let { " · code $it" } ?: ""), size = 14.sp); Spacer(Modifier.height(10.dp))
            if (id != "overall") Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { if (l.code != null) Btn("Invite", Modifier.weight(1f), main = true, icon = Icons.share) { invite(ctx, l) }; if (owner) Btn("Delete", Modifier.weight(1f), busy = go.busy) { ask = "delete" } else Btn("Leave", Modifier.weight(1f), busy = go.busy) { ask = "leave" } }
            if (stats != null && stats.managers.teams > 0) { Overview(stats); Head("Standings") } else Spacer(Modifier.height(14.dp))
        }
        item {
            val cols = listOf(Col("#", 44.dp), Col("Team and manager", 0.dp, true), Col("GW", 44.dp), Col("Total", 54.dp)) + if (owner) listOf(Col("", 44.dp)) else emptyList()
            if (d.standings.isEmpty()) Note("No teams yet", "Teams appear here when managers join.") else Shareable(l.name, "$SITE/#/league/$id") { Box1 { Grid(cols, d.standings.size, wideMin = 140.dp, onRow = { n.go("points/${d.standings[it].user_id}") }, rowColor = { if (d.standings[it].user_id == me) tint else Color.Transparent }) { i, c ->
                val s = d.standings[i]
                when (c) { 0 -> Text("${s.rank}"); 1 -> Column { B(s.team_name, lines = 1); Soft(s.manager, size = 12.sp, lines = 1) }; 2 -> Text("${s.gw_points}"); 3 -> B("${s.total}"); else -> if (s.user_id != me) androidx.compose.material3.IconButton({ out = s }) { androidx.compose.material3.Icon(Icons.close, "Remove ${s.team_name}", Modifier.size(18.dp), tint = pal.soft) } }
            } } }
            Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp)) { if (page > 1) Btn("Previous") { n.swap("league/$id/${page - 1}") }; if (d.standings.size == 50) Btn("Next") { n.swap("league/$id/${page + 1}") } }
        }
    }
    when (ask) {
        "leave" -> Ask("Leave this league?", "You can join again with the code.", "Leave", true, { ask = null }) { go { Net.post("/leagues/$id/leave"); Session.turn++; n.back() } }
        "delete" -> Ask("Delete this league?", "It is removed for every member. This cannot be undone.", "Delete", true, { ask = null }) { go { Net.send("DELETE", "/leagues/$id"); Session.turn++; n.back() } }
    }
    out?.let { s -> Ask("Remove ${s.team_name}?", "The team is taken out of this league.", "Remove", true, { out = null }) { go { Net.send("DELETE", "/leagues/$id/members/${s.user_id}"); Session.turn++ } } }
}

fun gwSeries(b: Boot, st: Stats): Pair<List<Int>, List<Series>> {
    val g = b.gameweeks.filter { millis(it.deadline) <= System.currentTimeMillis() && it.avg != null }; val mine = st.myHistory.associate { it.gw to it.points.toDouble() }
    return g.map { it.number } to listOfNotNull(if (mine.isNotEmpty()) Series("You", Color(0xFF00B894), g.map { mine[it.number] }) else null, Series("Average", Color(0xFF257DE0), g.map { it.avg }), Series("Highest", Color(0xFFF47230), g.map { it.highest?.toDouble() }))
}

@Composable
private fun Overview(st: Stats) {
    val b = boot; val n = nav; val m = st.managers; var all by remember { mutableStateOf(false) }
    Spacer(Modifier.height(4.dp)); Nums(listOf("${m.teams}" to "Managers", num(m.top_total ?: 0.0) to "Leader's points", num(m.avg_total ?: 0.0) to "Average total", "${st.gwWinners.maxOfOrNull { it.points } ?: "–"}" to "Best gameweek"), 2)
    Head("Points per gameweek"); val (g, s) = gwSeries(b, st); Box1(pad = 14.dp) { Lines(g, s) }
    if (st.gwWinners.isNotEmpty()) {
        Head("Gameweek winners"); val w = st.gwWinners.reversed()
        Rows(if (all) w else w.take(5)) { x -> Item({ n.go("points/${x.user_id}/${x.gw}") }) { Soft("GW${x.gw}", Modifier.width(40.dp)); Column(Modifier.weight(1f)) { B(x.team_name, lines = 1); Soft(x.manager, size = 12.sp) }; B("${x.points} pts") } }
        if (w.size > 5) LinkText(if (all) "Show fewer" else "Show all") { all = !all }
        st.gwWinners.groupBy { it.user_id }.values.maxBy { it.size }.let { if (it.size > 1) Soft("Most gameweek wins: ${it[0].team_name} (${it.size})", Modifier.padding(top = 6.dp), 14.sp) }
    }
}

/** An invitation link: what the league is, and a button to join. */
@Composable
fun JoinPage(raw: String) {
    val code = raw.uppercase().filter { it.isLetterOrDigit() || it == '-' }; val n = nav; val me = Session.me; val go = rememberDoing()
    val res = rememberRes<Invite>("/leagues/invite/$code", LocalTick.current)
    val l = res.data
    LaunchedEffect(l, res.error) { if (l != null && !res.busy) { if (l.member) { Session.invite = null; go.say("You are already in ${l.name}."); n.swap("league/${l.id}") } else Session.invite = code } else if ((res.error?.status ?: 0) == 404) Session.invite = null }
    DataPage(res) { x ->
        item {
            Hero { Text("You have been invited to join"); H(x.name, 28.sp, Modifier.padding(vertical = 4.dp)); Text("Created by ${x.owner ?: "a manager"}") }; Spacer(Modifier.height(12.dp))
            Nums(listOf(x.code to "League code", "${x.members}" to "Managers", "GW${x.start_gw}" to "Scoring from"), 3)
            if (x.top.isNotEmpty()) { Head("Top of the table"); Rows(x.top.withIndex().toList()) { (i, t) -> Item { Text(listOf("🥇", "🥈", "🥉")[i], fontSize = 20.sp); Column(Modifier.weight(1f)) { B(t.team_name); Soft(t.manager, size = 12.sp) }; B("${t.total_points}") } } }
            Spacer(Modifier.height(16.dp))
            if (me == null) { Soft("Log in or create a free account to join. You will come straight back to this invitation.", Modifier.padding(bottom = 10.dp), 14.sp); Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Btn("Create account", Modifier.weight(1f), main = true) { n.go("register") }; Btn("Log in", Modifier.weight(1f)) { n.go("login") } } }
            else if (!x.hasTeam) { Soft("Pick your 15 players first. Then come back here to join ${x.name}.", Modifier.padding(bottom = 10.dp), 14.sp); Btn("Pick your squad", Modifier.fillMaxWidth(), main = true) { n.go("create") } }
            else Btn("Join league", Modifier.fillMaxWidth(), main = true, busy = go.busy) { go { Net.post("/leagues/join", json("code" to code)); Session.invite = null; Session.turn++; go.say("Welcome to ${x.name}!"); n.swap("league/${x.id}") } }
            LinkText("Not now", Modifier.fillMaxWidth()) { Session.invite = null; if (!n.back()) n.tab("") }
        }
    }
}

/* ---------- History ---------- */

@Composable
fun HistoryPage(uid: Int) {
    val n = nav; val mine = uid == Session.me?.id; val moves = if (mine) rememberRes<List<Transfer>>("/my-team/transfers", LocalTick.current).data.orEmpty() else emptyList()
    DataPage(rememberRes<EntryPage>("/entry/$uid", LocalTick.current)) { d ->
        val e = d.entry
        item {
            H(e.team_name, 25.sp); Soft("${e.manager} · ${plural(e.total_points, "point")} · overall rank ${e.overall_rank}", Modifier.padding(bottom = 12.dp), 14.sp)
            if (d.history.isEmpty()) { Note("No gameweeks played yet", "Points will show here after the first deadline."); return@item }
            Box1(pad = 14.dp) { GwBars(d.history.map { it.number to it.points.toDouble() }, "points", d.history.maxBy { it.points }.number) }; Spacer(Modifier.height(12.dp))
            val h = d.history.reversed(); val cols = listOf(Col("GW", 36.dp), Col("Chip", 0.dp, true), Col("Pts", 40.dp), Col("Bench", 46.dp), Col("Rank", 46.dp), Col("Moves", 62.dp), Col("Total", 48.dp))
            Box1 { Grid(cols, h.size, wideMin = 70.dp, onRow = { n.go("points/$uid/${h[it].number}") }) { i, c -> val x = h[i]; when (c) { 0 -> Text("${x.number}"); 1 -> Soft(CHIPS[x.chip] ?: "", size = 12.sp); 2 -> B("${x.points}"); 3 -> Text("${x.bench_points}"); 4 -> Text("${x.rank ?: "–"}"); 5 -> Text("${x.transfers_made}" + if (x.transfer_cost > 0) " (−${x.transfer_cost})" else ""); else -> Text("${x.total}") } } }
        }
        if (moves.isNotEmpty()) { item { Head("Transfer history") }; item { Rows(moves) { x -> Item { Soft("GW${x.gw}", Modifier.width(42.dp)); Column(Modifier.weight(1f)) { B("${x.in_name}  ${money(x.price_in)}", color = pal.up); Text("${x.out_name}  ${money(x.price_out)}", color = pal.down, fontSize = 14.sp) }; Soft(fmt(x.created_at, "d MMM"), size = 12.sp) } } } }
    }
}

/* ---------- Price changes ---------- */

@Composable
fun PricesPage() {
    val b = boot; var gw by remember { mutableStateOf<Int?>(null) }; val n = nav
    DataPage(rememberRes<List<PriceChange>>("/prices", LocalTick.current)) { all ->
        val gws = all.map { it.gw }.distinct().sortedDescending(); val g = gw ?: gws.firstOrNull(); val l = all.filter { it.gw == g && b.player(it.id) != null }
        item {
            if (gws.isEmpty()) Note("No price changes yet", "They appear after the first gameweek is final.") else {
                Pick(gws.map { it to "After Gameweek $it" }, g!!, Modifier.fillMaxWidth(), "Gameweek") { gw = it }
                listOf("Risers" to l.filter { it.by > 0 }, "Fallers" to l.filter { it.by < 0 }.reversed()).forEach { (t, x) -> Head(t, "${x.size}"); if (x.isEmpty()) Box1(pad = 14.dp) { Soft("None.") } else Rows(x) { c -> PlayerRow(b.player(c.id)!!, "${money(c.old_price)} → ${money(c.new_price)}", { n.go("player/${c.id}") }) { Change(c.by) } } }
            }
            Head("How prices move"); Box1(pad = 14.dp) { Text("Prices move when each gameweek ends, by the average points over the last 3 gameweeks."); Spacer(Modifier.height(8.dp)); listOf("8 or more" to "▲ 0.3", "6 to 7.9" to "▲ 0.2", "4.5 to 5.9" to "▲ 0.1", "1.5 to 4.4" to "no change", "0.5 to 1.4" to "▼ 0.1", "under 0.5" to "▼ 0.2").forEach { (a, c) -> Row(Modifier.padding(vertical = 3.dp)) { Text(a, Modifier.weight(1f)); B(c) } }
                Soft("Falls for form apply to players who featured in 2 or more of the 3 gameweeks. Players above K4.5m with no minutes in 3 gameweeks lose 0.1. Prices stay between K3.5m and K15.0m. When you sell, you keep half of any rise since you bought.", Modifier.padding(top = 8.dp)) }
        }
    }
}

/* ---------- Rules and about ---------- */

@Composable
private fun Points1(vararg t: String) = Box1(pad = 14.dp) { t.forEach { Row(Modifier.padding(vertical = 4.dp)) { Text("•  "); Text(it) } } }

@Composable
fun RulesPage() {
    val r = boot.rules; val p = r.points
    PlainPage {
        item {
            Head("Your squad"); Points1("15 players: ${r.squad["GK"]} goalkeepers, ${r.squad["DEF"]} defenders, ${r.squad["MID"]} midfielders, ${r.squad["FWD"]} forwards.", "Budget of K${num(r.budget)}m. No more than ${r.maxPerClub} players from one club.", "Each gameweek pick 11 starters: 1 goalkeeper, 3–5 defenders, 2–5 midfielders, 1–3 forwards. Changes lock at the deadline, 90 minutes before the first match.",
                "Your captain scores double points. If the captain doesn't play, the vice-captain does.", "If a starter doesn't play, a bench player who did comes in automatically, in bench order, keeping a valid formation.")
            Head("Transfers and chips"); Points1("Unlimited free transfers before your first deadline.", "After that you get 1 free transfer each gameweek. Unused ones roll over, up to ${r.maxFreeTransfers}. Each extra transfer costs ${r.transferCost} points.", "When a player's price rises you keep half the rise when selling.", "Wildcard: unlimited free transfers for one gameweek.", "Bench Boost: your bench players' points count.", "Triple Captain: your captain scores triple.", "Each chip can be played once per season, one per gameweek.")
            Head("Scoring")
            fun four(v: Int) = List(4) { "$v" }
            val rows = listOf("Up to 60 minutes" to four(p.minutesUnder60), "60 minutes or more" to four(p.minutes60), "Goal" to POSITIONS.map { "${p.goal[it]}" }, "Assist" to four(p.assist), "Clean sheet (60+ min)" to POSITIONS.map { "${p.cleanSheet[it]}" }, "Every ${p.savesPerPoint} saves" to listOf("1", "–", "–", "–"), "Penalty saved" to listOf("${p.penSaved}", "–", "–", "–"), "Penalty missed" to four(p.penMissed),
                "Every ${p.concededPerMinus} goals conceded" to listOf("-1", "-1", "–", "–"), "Yellow card" to four(p.yellow), "Red card" to four(p.red), "Own goal" to four(p.ownGoal), "Bonus (best players)" to List(4) { "1–3" })
            Box1 { Grid(listOf(Col("Action", 0.dp, true)) + POSITIONS.map { Col(it, 44.dp) }, rows.size, 0) { i, c -> if (c == 0) Text(rows[i].first, fontSize = 14.sp) else Text(rows[i].second[c - 1]) } }
        }
    }
}

@Composable
fun AboutPage() = PlainPage {
    item {
        Hero { H("Maravvi Fantasy", 26.sp); Text("Fantasy football for the FDH Bank Premiership") }
        Head("About this app"); Points1("Pick 15 players from Malawi's top flight, choose a captain each gameweek and score points from real match performances.", "Transfers and chips: Wildcard, Bench Boost and Triple Captain.", "Live scores, match timelines and automatic fantasy points.", "Log table, fixtures, results and fixture difficulty.", "Stats centre, Team of the Week and private leagues.")
        Head("Created by"); val ctx = LocalContext.current; Rows(listOf(0)) { Item({ openLink(ctx, "https://noel.easytechlimited.com") }) { Column(Modifier.weight(1f)) { B("Noel Owen Kakhobwe"); Soft("Designed and coded this app") } } }
        Head("Your details"); Rows(listOf("Privacy notice" to "/privacy", "Terms" to "/terms", "Delete my account" to "/privacy#delete")) { (name, path) -> Item({ openLink(ctx, SITE + path) }) { B(name, Modifier.weight(1f)); Soft("›") } }
        Soft("© 2026 Maravvi Fantasy · app version ${BuildConfig.VERSION_NAME}", Modifier.fillMaxWidth().padding(top = 18.dp), align = TextAlign.Center)
    }
}
