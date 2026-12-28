package com.maravvi.fantasy

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*

@Composable
fun SeasonPage() {
    val b = boot; val n = nav; var q by remember { mutableStateOf("") }
    DataPage(LocalFixtures.current) { fx ->
        item { SearchField(q, "Search players and clubs") { q = it } }
        if (q.isNotBlank()) {
            val t = q.trim(); val clubs = b.clubs.filter { it.name.contains(t, true) || it.short_name.equals(t, true) }; val players = b.players.filter { it.name.contains(t, true) }.sortedByDescending { it.total_points }.take(25)
            item { Spacer(Modifier.height(12.dp)); if (clubs.isEmpty() && players.isEmpty()) Note("Nothing found", "No player or club matches “$t”.") else Box1 { clubs.forEach { c -> Item({ n.go("results/club-${c.id}") }) { Shirt(c); Column { B(c.name); Soft("Club") } }; Line() }; players.forEachIndexed { i, p -> if (i > 0) Line(); PlayerRow(p) { B("${p.total_points} pts") } } } }
            return@DataPage
        }
        val live = fx.filter { it.state() == State.LIVE }; if (live.isNotEmpty()) item { Head("Live now"); Rows(live) { MatchRow(it) } }
        item {
            Menu("League", listOf(Triple("Log table", "", "table"), Triple("Fixtures", "", "fixtures"), Triple("Results", "", "results"), Triple("League overview", "", "stats/league"), Triple("Club stats", "", "stats/clubs"), Triple("Past seasons", "", "seasons")))
            if (fx.any { it.played }) { Head("Log table") { LinkText("Full table") { n.go("table") } }; LogTable(leagueTable(b.clubs, fx).take(8), b.clubs.size, fx.all { it.finished }, true) }
            Menu("Stats", listOf(Triple("Player leaders", "", "stats/leaders"), Triple("All player statistics", "", "stats/players"), Triple("Team of the Week", "", "stats/dream"), Triple("Fantasy game stats", "", "stats/fantasy"), Triple("Fixture Difficulty Rating", "", "fdr")))
        }
    }
}

@Composable
fun TablePage() {
    val b = boot
    DataPage(LocalFixtures.current) { fx -> item {
        Shareable("FDH Bank Premiership table", "$SITE/#/table") { LogTable(leagueTable(b.clubs, fx), b.clubs.size, fx.isNotEmpty() && fx.all { it.finished }) }
        Row(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(16.dp)) { Key(Color(0xFF19C37D), "CAF places"); Key(Color(0xFFD6293E), "Relegation") }
        Soft("${fx.count { it.finished }} of ${fx.size} matches played. Sorted by points, then goal difference, then goals scored. Slide the table sideways for the form. Tap a club for its results.")
    } }
}

@Composable
fun FixturesPage(asked: Int?) {
    val b = boot; val n = nav; val gws = b.gameweeks; val gw = b.gw(asked ?: b.next ?: b.current) ?: gws.firstOrNull()
    if (gw == null) { PlainPage { item { Note("No fixtures yet", "They appear here once the schedule is ready.") } }; return }
    DataPage(LocalFixtures.current) { fx ->
        val i = gws.indexOf(gw); val l = fx.filter { it.gw == gw.number }.sortedBy { millis(it.kickoff) }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton({ n.swap("fixtures/${gws[i - 1].number}") }, enabled = i > 0) { Icon(Icons.back, "Previous gameweek", tint = if (i > 0) pal.ink else pal.line) }
                Pick(gws.map { it.number to it.name }, gw.number, Modifier.weight(1f), "Gameweek") { n.swap("fixtures/$it") }
                IconButton({ n.swap("fixtures/${gws[i + 1].number}") }, enabled = i < gws.lastIndex) { Icon(Icons.next, "Next gameweek", tint = if (i < gws.lastIndex) pal.ink else pal.line) }
            }
            Spacer(Modifier.height(10.dp)); if (millis(gw.deadline) > System.currentTimeMillis()) { Soft("Deadline: ${deadlineText(gw.deadline)}", Modifier.fillMaxWidth().padding(bottom = 8.dp), 14.sp, TextAlign.Center); Countdown(gw.deadline) } else Soft("Deadline passed: ${deadlineText(gw.deadline)}", Modifier.fillMaxWidth(), align = TextAlign.Center)
            if (l.isNotEmpty()) { val k = b.clubs.associateWith { c -> l.count { it.has(c.id) } }; val two = k.filter { it.value > 1 }.keys; val none = k.filter { it.value == 0 }.keys; if (two.isNotEmpty()) Tip("Double gameweek: ${two.joinToString { it.name }}"); if (none.isNotEmpty()) { Spacer(Modifier.height(8.dp)); Tip("No match: ${none.joinToString { it.name }}") } }
        }
        if (l.isEmpty()) item { Spacer(Modifier.height(12.dp)); Note("No fixtures in this gameweek", "Try another gameweek.") }
        l.groupBy { day(it.kickoff) }.forEach { (d, m) -> item { Head(fmt(d, "EEEE d MMMM")); Rows(m) { MatchRow(it) } } }
    }
}

@Composable
fun ResultsPage(club: Int?) {
    val b = boot; val n = nav
    DataPage(LocalFixtures.current) { fx ->
        item { ClubPick(club) { n.swap(if (it == null) "results" else "results/club-$it") }; Spacer(Modifier.height(12.dp)) }
        val mine = fx.filter { club == null || it.has(club) }
        if (club != null) {
            val r = leagueTable(b.clubs, fx).find { it.club.id == club }
            if (r != null) item { Hero { Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Shirt(r.club, 58.dp); Column { H(r.club.name, 24.sp); Text("${ordinal(r.pos)} · ${plural(r.pts, "point")} · ${r.p} played"); Text("${r.w} won, ${r.d} drawn, ${r.l} lost", fontSize = 14.sp); Spacer(Modifier.height(6.dp)); Forms(r.form) } } } }
            val up = mine.filter { !it.finished && !it.started }.sortedBy { millis(it.kickoff) }.take(5); if (up.isNotEmpty()) item { Head("Upcoming"); Rows(up) { MatchRow(it, true) } }
            val squad = b.players.filter { it.club_id == club }.sortedWith(compareBy<Player> { POSITIONS.indexOf(it.position) }.thenByDescending { it.total_points })
            if (squad.isNotEmpty()) item { var all by remember { mutableStateOf(false) }; Head("Players", "${squad.size}"); Rows(if (all) squad else squad.sortedByDescending { it.total_points }.take(5)) { PlayerRow(it) { B("${it.total_points} pts") } }; LinkText(if (all) "Show the best 5" else "Show all players") { all = !all } }
        }
        val done = mine.filter { it.played }.sortedByDescending { millis(it.kickoff) }.groupBy { it.gw }.toSortedMap(compareByDescending { it })
        if (done.isEmpty()) item { Note("No results yet", "They appear here once matches have been played.") }
        done.forEach { (g, l) -> item(key = "g$g") { Head(b.gw(g)?.name ?: "Gameweek $g"); Rows(l) { MatchRow(it, true) } } }
    }
}

@Composable
fun FdrPage() {
    val b = boot; val n = nav; val from = b.next ?: b.current ?: 1; val gws = b.gameweeks.map { it.number }.filter { it >= from }.take(6)
    DataPage(LocalFixtures.current) { fx ->
        val rows = b.clubs.map { c -> val m = gws.map { g -> fx.filter { it.gw == g && it.has(c.id) }.map { Coming(g, b.versus(it, c.id), b.difficulty(it.other(c.id))) } }; Triple(c, m, m.flatten().map { it.d }.average().let { if (it.isNaN()) 3.0 else it }) }.sortedBy { it.third }
        item {
            Soft("The next ${gws.size} gameweeks. Difficulty is the opponent's rating, which follows the log table: 1 is easy, 5 is hard. Clubs with the easiest run are at the top.", Modifier.padding(bottom = 10.dp), 14.sp)
            Row(Modifier.padding(bottom = 10.dp), Arrangement.spacedBy(6.dp)) { (1..5).forEach { Fdr(it) } }
            Box1 { Grid(listOf(Col("Club", 0.dp, true), Col("Avg", 40.dp)) + gws.map { Col("GW$it", 74.dp) }, rows.size, 0, 76.dp, onRow = { n.go("results/club-${rows[it].first.id}") }) { i, c -> val (club, m, avg) = rows[i]; when (c) { 0 -> Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { Shirt(club, 22.dp); B(club.short_name, size = 14.sp) }; 1 -> Text(f1(avg)); else -> Column(Modifier.padding(horizontal = 2.dp), Arrangement.spacedBy(2.dp)) { m[c - 2].forEach { Fdr(it.d, it.label, Modifier.fillMaxWidth()) }; if (m[c - 2].isEmpty()) Soft("–") } } } }
        }
    }
}

/* ---------- One match ---------- */

@Composable
fun MatchScreen(id: Int) {
    val b = boot; val n = nav; val ctx = LocalContext.current; val all = LocalFixtures.current.data.orEmpty(); var tab by remember { mutableStateOf("points") }
    DataPage(rememberRes<FixturePage>("/fixtures/$id", LocalTick.current)) { d ->
        val f = all.find { it.id == id }?.copy(events = d.fixture.events) ?: d.fixture; val h = b.club(f.home_club_id); val a = b.club(f.away_club_id); val s = f.state(); val table = leagueTable(b.clubs, all)
        fun side(c: Club) = d.stats.filter { it.club_id == c.id }
        item {
            Hero {
                Text("${b.gw(f.gw)?.name ?: "Gameweek ${f.gw}"} · ${fmt(f.kickoff, "EEE d MMM, HH:mm")}" + (f.venue?.let { " · $it" } ?: ""), Modifier.fillMaxWidth(), fontSize = 13.sp, textAlign = TextAlign.Center)
                Row(Modifier.padding(top = 12.dp)) {
                    @Composable fun club(c: Club) = Column(Modifier.weight(1f).clickable { n.go("results/club-${c.id}") }, horizontalAlignment = Alignment.CenterHorizontally) { Shirt(c, 56.dp); H(c.name, 17.sp, Modifier.padding(vertical = 4.dp), align = TextAlign.Center); table.find { it.club.id == c.id }?.let { Text("${ordinal(it.pos)} · ${it.pts} pts", fontSize = 12.sp); Spacer(Modifier.height(5.dp)); Forms(it.form) } }
                    club(h)
                    Column(Modifier.width(110.dp), horizontalAlignment = Alignment.CenterHorizontally) { H(if (f.played) "${f.home_score} – ${f.away_score}" else hhmm(f.kickoff), 36.sp, Modifier.padding(top = 10.dp)); Text(when { f.status == "PST" -> "Postponed"; s == State.DONE -> "Full time"; s == State.LIVE -> if (f.status == "HT") "Half time" else "Live ${f.elapsed?.let { "$it'" } ?: ""}"; s == State.AWAITING -> "Awaiting result"; else -> "Upcoming" }, fontSize = 13.sp, textAlign = TextAlign.Center) }
                    club(a)
                }
                val goals = listOf(h, a).map { c -> side(c).filter { it.goals > 0 }.map { "⚽ ${it.name}" + if (it.goals > 1) " ×${it.goals}" else "" } + d.stats.filter { it.club_id != c.id && it.own_goals > 0 }.map { "⚽ ${it.name} (own goal)" } + side(c).filter { it.pens_missed > 0 }.map { "✖ ${it.name} (penalty missed)" } + side(c).filter { it.red > 0 }.map { "🟥 ${it.name}" } }
                if (goals.any { it.isNotEmpty() }) Row(Modifier.padding(top = 14.dp), Arrangement.spacedBy(14.dp)) { Text(goals[0].joinToString("\n"), Modifier.weight(1f), fontSize = 13.sp, textAlign = TextAlign.End); Text(goals[1].joinToString("\n"), Modifier.weight(1f), fontSize = 13.sp) }
                if (s == State.UPCOMING && f.status != "PST") { Text("Kick-off in", Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp), textAlign = TextAlign.Center, fontSize = 13.sp); Countdown(f.kickoff) }
            }
            Spacer(Modifier.height(10.dp)); Btn("Share", Modifier.fillMaxWidth(), icon = Icons.share) { shareText(ctx, (if (f.played) "${h.name} ${f.home_score}–${f.away_score} ${a.name}" else "${h.name} v ${a.name}, ${fmt(f.kickoff, "EEE d MMM, HH:mm")}") + "\n$SITE/#/match/$id") }
        }
        if (d.stats.isEmpty()) item { Spacer(Modifier.height(14.dp)); Tip(if (s == State.UPCOMING) "Line-ups, scorers and fantasy points appear here once the match is played." else "The result and player statistics will appear here shortly.") }
        else {
            item { Spacer(Modifier.height(8.dp)); Tabs(listOfNotNull("points" to "Fantasy points", if (!f.events.isNullOrEmpty()) "events" to "Timeline" else null, "stats" to "Match stats"), tab) { tab = it }; Spacer(Modifier.height(4.dp)) }
            when (tab) {
                "events" -> item { Spacer(Modifier.height(10.dp)); Rows(f.events.orEmpty()) { e -> Item {
                    val t = e.type.orEmpty().lowercase(); val x = e.detail.orEmpty().lowercase()
                    B("${e.min}${e.extra?.let { "+$it" } ?: ""}'", Modifier.width(44.dp)); Text(if ("goal" in t) (if ("missed" in x) "✖" else "⚽") else if ("card" in t) (if ("red" in x || "second" in x) "🟥" else "🟨") else if ("subst" in t) "⇄" else "•"); Column(Modifier.weight(1f)) { B(e.player.orEmpty()); Soft(listOfNotNull(if (e.club == "home") h.name else a.name, e.assist?.let { if ("subst" in t) "with $it" else "assist $it" }, e.detail).joinToString(" · ")) }
                } } }
                "stats" -> item { val l = listOf<Pair<String, (Stat) -> Int>>("Goals" to { it.goals }, "Assists" to { it.assists }, "Saves" to { it.saves }, "Yellow cards" to { it.yellow }, "Red cards" to { it.red }, "Penalties saved" to { it.pens_saved }, "Penalties missed" to { it.pens_missed }, "Own goals" to { it.own_goals }, "Bonus points" to { it.bonus }, "Fantasy points" to { it.points }).map { (t, k) -> Triple(t, side(h).sumOf(k), side(a).sumOf(k)) }.filter { it.second + it.third > 0 }
                    Spacer(Modifier.height(10.dp)); Box1(pad = 14.dp) { Row { Key(pal.home, h.name, Modifier.weight(1f)); Key(pal.away, a.name) }; l.forEach { Duo(it.first, it.second.toDouble(), it.third.toDouble()) } } }
                else -> {
                    item { Head("Best players"); Rows(d.stats.sortedByDescending { it.points }.take(5)) { x -> Performer(x) } }
                    listOf(h, a).forEach { c -> val l = side(c).filter { it.minutes > 0 }.sortedByDescending { it.minutes }; item { Head(c.name); if (l.isEmpty()) Soft("Line-up not available yet.") else { Rows(l.take(11).sortedBy { POSITIONS.indexOf(it.position) }) { Performer(it) }; if (l.size > 11) { Soft("Substitutes used", Modifier.padding(vertical = 8.dp)); Rows(l.drop(11)) { Performer(it) } } } } }
                }
            }
        }
        val met = all.filter { it.id != id && it.finished && it.has(h.id) && it.has(a.id) }; if (met.isNotEmpty()) item { Head("Earlier this season"); Rows(met) { MatchRow(it, true) } }
        val rest = all.filter { it.gw == f.gw && it.id != id }.sortedBy { millis(it.kickoff) }; if (rest.isNotEmpty()) item { Head("Other matches in gameweek ${f.gw}"); Rows(rest) { MatchRow(it, true) } }
    }
}

@Composable
private fun Performer(x: Stat) {
    val n = nav
    Item({ n.go("player/${x.player_id}") }) {
        Pos(x.position); Column(Modifier.weight(1f)) { B(x.name, lines = 1); Soft("${boot.club(x.club_id).short_name} · ${x.minutes} min" + if (x.bonus > 0) " · +${x.bonus} bonus" else "") }
        Text("⚽".repeat(x.goals.coerceAtMost(4)) + "🅰️".repeat(x.assists.coerceAtMost(3)), fontSize = 13.sp); if (x.yellow > 0) YellowCard(); if (x.red > 0) YellowCard(false); H("${x.points}", 20.sp, Modifier.widthIn(min = 26.dp), align = TextAlign.End)
    }
}

/* ---------- Finished seasons ---------- */

@Composable
private fun Award(sign: String, label: String, p: AwardPlayer?, more: String) { if (p != null) Item { Text(sign, fontSize = 24.sp); Column(Modifier.weight(1f)) { Soft(label, size = 12.sp); B(p.name); Soft(listOf(p.at, more).filter { it.isNotEmpty() }.joinToString(" · ")) } } }

@Composable
fun SeasonsPage() {
    val me = Session.me?.id; val tint = pal.tint
    DataPage(rememberRes<List<Season>>("/seasons", LocalTick.current)) { l ->
        if (l.isEmpty()) item { Note("No past seasons yet", "A season appears here once it has closed and a new one begins.") }
        l.forEach { s ->
            val a = s.summary ?: Awards()
            item(key = s.id) {
                Head(s.name, listOfNotNull(s.started_at, s.closed_at).joinToString(" – ") { fmt(it, "MMM yyyy") })
                s.mine?.let { m -> Tip("You finished ${ordinal(m.rank)} of ${s.managers} with ${plural(m.points, "point")} (${m.team_name})."); if (!m.history.isNullOrEmpty()) { Box1(pad = 14.dp) { GwBars(m.history.map { it.gw to it.points.toDouble() }, "points", m.best_gw) }; Spacer(Modifier.height(12.dp)) } }
                Box1 { a.champions?.let { Item { Text("🏆", fontSize = 24.sp); Column { Soft("Champions", size = 12.sp); B(it.name); Soft("${it.pts} points · ${it.w} won, ${it.d} drawn, ${it.l} lost") } } }; Award("👟", "Golden Boot", a.goldenBoot.firstOrNull(), "${a.goldenBoot.firstOrNull()?.goals} goals"); Award("🎯", "Playmaker", a.playmaker.firstOrNull(), "${a.playmaker.firstOrNull()?.assists} assists"); Award("🧤", "Golden Glove", a.goldenGlove.firstOrNull(), "${a.goldenGlove.firstOrNull()?.cs} clean sheets"); Award("⭐", "Fantasy Player of the Season", a.playerOfSeason.firstOrNull(), "${a.playerOfSeason.firstOrNull()?.pts} points") }
                if (s.top.isNotEmpty()) { Soft("Final fantasy standings", Modifier.padding(top = 14.dp, bottom = 6.dp), weight = androidx.compose.ui.text.font.FontWeight.Bold); Rows(s.top) { t -> Item(modifier = if (me != null && t.user_id == me) Modifier.background(tint) else Modifier) { B("${t.rank}", Modifier.width(26.dp)); Column(Modifier.weight(1f)) { B(t.team_name); Soft(t.manager, size = 12.sp) }; B("${t.points}") } } }
                a.table?.take(5)?.let { t -> Soft("Final table, top 5", Modifier.padding(top = 14.dp, bottom = 6.dp), weight = androidx.compose.ui.text.font.FontWeight.Bold); Rows(t.withIndex().toList()) { (i, c) -> Item { Text("${i + 1}", Modifier.width(26.dp)); B(c.name, Modifier.weight(1f)); Text("${c.pts} pts") } } }
            }
        }
    }
}

private class Slide(val from: Long, val to: Long, val content: @Composable ColumnScope.() -> Unit)

/** The season told in cards. Tap the right half for the next one, the left half to go back. */
@Composable
fun WrappedPage() {
    val b = boot; val n = nav; val ctx = LocalContext.current; val res = rememberRes<Wrapped>("/wrapped"); val d = res.data
    if (d == null) { if (res.error?.status == 403) PlainPage { item { Hero { Text("🎁", fontSize = 48.sp); H("Season Wrapped", 27.sp); Text(res.error!!.message!!, Modifier.padding(vertical = 8.dp)); Text("Gameweeks finished: ${b.gameweeks.count { it.is_finished }} of ${b.seasonGameweeks}", fontSize = 14.sp) } } } else DataPage(res) {}; return }
    val a = d.awards; val me = d.me; var i by remember { mutableIntStateOf(0) }
    @Composable fun Small(t: String) = Text(t, Modifier.padding(vertical = 6.dp), fontSize = 17.sp, lineHeight = 23.sp, textAlign = TextAlign.Center)
    @Composable fun Big(t: String) = H(t, 62.sp, align = TextAlign.Center)
    @Composable fun Name(t: String) = H(t, 34.sp, Modifier.padding(vertical = 6.dp), align = TextAlign.Center)
    @Composable fun Rank(l: List<Triple<String, String, String>>) = Column(Modifier.padding(top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0x33000000)).padding(horizontal = 14.dp, vertical = 6.dp)) { l.forEach { (x, y, z) -> Row(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(12.dp)) { Text(x); B(y, Modifier.weight(1f)); Text(z) } } }
    val slides = buildList {
        add(Slide(0xFF1F6FE5, 0xFF0C8A65) { Small("Maravvi Fantasy"); Name("Your Season Wrapped"); Small(me?.let { "${it.team} · ${it.manager}" } ?: "The FDH Bank Premiership season in review"); Small("Tap to begin →") })
        if (me != null) {
            add(Slide(0xFF7B2FF7, 0xFF1F6FE5) { Small("This season you scored"); Big("%,d".format(me.total)); Small("points over ${me.gameweeks} gameweeks. That is ${num(me.average)} a week on average.") })
            add(Slide(0xFFD42A56, 0xFF7B2FF7) { Small("You finished"); Big(ordinal(me.rank)); Small("out of ${plural(me.teams, "manager")}: the top ${maxOf(1, Math.ceil(me.rank * 100.0 / maxOf(1, me.teams)).toInt())}%"); if (me.gwWins > 0) Small("and won ${plural(me.gwWins, "gameweek")} outright 🥇") })
            me.best?.let { x -> add(Slide(0xFF0F2142, 0xFF0C8A65) { Small("Your best week"); Big("${x.points}"); Small("points in Gameweek ${x.number}"); GwBars(me.history.map { it.gw to it.points.toDouble() }, "points", x.number); me.worst?.let { Small("Toughest: Gameweek ${it.number} with ${plural(it.points, "point")}") } }) }
            if (me.mvp.isNotEmpty()) add(Slide(0xFFB9500A, 0xFFD42A56) { Small("Your best player"); Name(me.mvp[0].name); Small("${me.mvp[0].at} earned you ${me.mvp[0].pts} points"); Rank(me.mvp.drop(1).mapIndexed { k, x -> Triple("${k + 2}", x.name, "${x.pts} pts") }) })
            add(Slide(0xFF0C8A65, 0xFF0B5BD3) { Small("Captain's armband"); Big("${me.captainPoints}"); Small("points from your captains"); me.bestCaptain?.let { Small("Best call: ${it.name} in Gameweek ${it.gw}, ${it.pts} points") } })
            add(Slide(0xFF08142B, 0xFF7B2FF7) { Small("Wheeling and dealing"); Big("${me.transfers}"); Small("transfers made, ${if (me.hits > 0) "${me.hits} points spent on extra ones" else "no points spent on extra ones 👏"}"); if (me.chips.isEmpty()) Small("You kept all your chips in the bag.") else Rank(me.chips.map { Triple("⚡", CHIPS[it.chip] ?: it.chip, "GW${it.gw} · ${it.points} pts") }) })
            add(Slide(0xFFD42A56, 0xFFB9500A) { Small("Left on the bench"); Big("${me.bench}"); Small("points sat on your bench this season") })
            if (me.leagues.isNotEmpty()) add(Slide(0xFF0B5BD3, 0xFF08142B) { Small("Your leagues"); Rank(me.leagues.map { Triple(listOf("🏆", "🥈", "🥉").getOrElse(it.rank - 1) { "•" }, it.name, "${ordinal(it.rank)} of ${it.size}") }) })
        }
        a.champions?.let { c -> add(Slide(0xFF9A6B00, 0xFF9A3412) { Small("FDH Bank Premiership champions"); Text("🏆", fontSize = 60.sp); Name(c.name); Small("${c.pts} points · ${c.w} won, ${c.d} drawn, ${c.l} lost · ${c.gf} goals"); if (a.relegated.isNotEmpty()) Small("Relegated: ${a.relegated.joinToString { it.name }}") }) }
        add(Slide(0xFF7B2FF7, 0xFF1F6FE5) { Small("Season awards"); Rank(listOfNotNull(a.goldenBoot.firstOrNull()?.let { Triple("👟", it.name, "${it.goals} goals") }, a.playmaker.firstOrNull()?.let { Triple("🎯", it.name, "${it.assists} assists") }, a.goldenGlove.firstOrNull()?.let { Triple("🧤", it.name, "${it.cs} clean sheets") })) })
        a.playerOfSeason.firstOrNull()?.let { p -> add(Slide(0xFFB9500A, 0xFFD42A56) { Small("Fantasy Player of the Season"); Name("⭐ ${p.name}"); Small("${p.at} · ${p.pts} points"); Rank(a.playerOfSeason.drop(1).mapIndexed { k, x -> Triple("${k + 2}", x.name, "${x.pts} pts") }) }) }
        if (a.teamOfSeason.isNotEmpty()) add(Slide(0xFFD42A56, 0xFF7B2FF7) { Small("Team of the Season"); Rank(a.teamOfSeason.sortedBy { POSITIONS.indexOf(it.position) }.map { Triple(it.position, it.name, "${it.pts}") }) })
        a.managers.firstOrNull()?.let { m -> add(Slide(0xFF0C8A65, 0xFF0B5BD3) { Small("Manager of the Season"); Name("🥇 ${m.team_name}"); Small("${m.manager} · ${m.total_points} points"); Rank(a.managers.drop(1).mapIndexed { k, x -> Triple(if (k == 0) "🥈" else "🥉", x.team_name, "${x.total_points}") }) }) }
        add(Slide(0xFF08142B, 0xFF7B2FF7) { Small("The season in numbers"); Rank(listOfNotNull(Triple("⚽", "Goals in ${a.matches} matches", "${a.totalGoals}"), Triple("👥", "Fantasy managers", "${a.teamCount}"), a.mostCaptained?.let { Triple("©️", it.name, "captain ${it.n}×") }, a.mostTransferredIn?.let { Triple("⇄", it.name, "bought ${it.n}×") }, a.biggestRiser?.takeIf { (it.rise ?: 0.0) > 0 }?.let { Triple("▲", it.name, "${money(it.start_price)} → ${money(it.price)}") })) })
        add(Slide(0xFF1F6FE5, 0xFF0C8A65) { Text("🎉", fontSize = 60.sp); Name("That's a wrap!"); Small("Thanks for playing Maravvi Fantasy. See you next season."); Spacer(Modifier.height(16.dp)); WhiteBtn("Share my Wrapped", icon = Icons.share) { shareText(ctx, if (me != null) "My Maravvi Fantasy Season Wrapped: ${me.total} points, finished ${ordinal(me.rank)} of ${me.teams}${me.mvp.firstOrNull()?.let { ", best player ${it.name}" } ?: ""}. $SITE" else "Maravvi Fantasy Season Wrapped $SITE") }; Spacer(Modifier.height(8.dp)); WhiteBtn("Done") { if (!n.back()) n.tab("fantasy") } })
    }
    val s = slides[i.coerceIn(slides.indices)]
    Column(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(s.from), Color(s.to)))).padding(16.dp)) {
        androidx.compose.runtime.CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides Color.White) {
            Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) { slides.indices.forEach { Box(Modifier.weight(1f).height(3.dp).clip(RoundedCornerShape(2.dp)).background(if (it <= i) Color.White else Color(0x55FFFFFF))) } }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                Row(Modifier.fillMaxSize()) { Box(Modifier.weight(1f).fillMaxHeight().clickable(null, null, onClickLabel = "Previous") { if (i > 0) i-- }); Box(Modifier.weight(1f).fillMaxHeight().clickable(null, null, onClickLabel = "Next") { if (i < slides.lastIndex) i++ }) }
                Column(Modifier.align(Alignment.Center).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { s.content(this) }
            }
        }
    }
}
