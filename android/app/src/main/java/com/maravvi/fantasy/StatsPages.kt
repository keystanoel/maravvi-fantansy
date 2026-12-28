package com.maravvi.fantasy

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*

private val TABS = listOf("leaders" to "Leaders", "players" to "All players", "dream" to "Team of the Week", "fantasy" to "Fantasy game", "league" to "League", "clubs" to "Clubs")

@Composable
fun StatsPage(first: String, gw: Int?) {
    val b = boot; var tab by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(if (TABS.any { it.first == first }) first else "leaders") }; val fx = LocalFixtures.current.data.orEmpty()
    var pos by remember { mutableStateOf("ALL") }; var club by remember { mutableStateOf<Int?>(null) }; var q by remember { mutableStateOf("") }; var sort by remember { mutableStateOf("points") }; var week by remember { mutableStateOf(gw) }
    DataPage(rememberRes<Stats>("/stats", LocalTick.current)) { st ->
        val l = b.lines(st)
        item(key = "tabs") { Tabs(TABS, tab) { tab = it }; Spacer(Modifier.height(12.dp)) }
        when (tab) {
            "players" -> {
                item(key = "filter") { Chips(listOf("ALL" to "All") + POSITIONS.map { it to POS_NAME[it]!! }, pos) { pos = it }; SearchField(q, "Search player") { q = it }; Row(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(8.dp)) { ClubPick(club, Modifier.weight(1f)) { club = it }; Pick(KINDS.map { it.key to it.name }, sort, Modifier.weight(1f), "Sort by") { sort = it } } }
                val k = KINDS.first { it.key == sort }; val found = l.filter { (pos == "ALL" || it.p.position == pos) && (club == null || it.p.club_id == club) && it.p.name.contains(q.trim(), true) }.sortedWith(compareByDescending<Line1> { k.of(it) }.thenByDescending { it.points })
                item(key = "count") { Soft("${plural(found.size, "player")}, sorted by ${k.name.lowercase()}", Modifier.padding(bottom = 8.dp)) }
                items(found.size, key = { found[it].p.id }) { i -> val x = found[i]; Column(Modifier.background(pal.card)) { if (i > 0) Line(); PlayerRow(x.p, "${money(x.p.price)} · ${x.t.apps} apps · ${x.t.goals} G · ${x.t.assists} A") { B(k.show(k.of(x))) } } }
            }
            "dream" -> item(key = tab) { Dream(st, l, week) { week = it } }
            "fantasy" -> item(key = tab) { Game(st, l) }
            "league" -> item(key = tab) { League1(l, fx) }
            "clubs" -> item(key = tab) { Clubs(l, fx) }
            else -> LEADERS.forEach { (title, k, only) -> item(key = title) { val top = l.filter { k.of(it) > 0 && only(it) }.sortedWith(compareByDescending<Line1> { k.of(it) }.thenByDescending { it.points }).take(5); if (top.isNotEmpty()) { Head(title); Shareable(title, "$SITE/#/stats/leaders") { Box1(pad = 14.dp) { NameBars(top.map { it.bar(k.of(it), b) }, k.show) } } } } }
        }
    }
}

private class Kind(val key: String, val name: String, val show: (Double) -> String = { num(it) }, val of: (Line1) -> Double)
private val KINDS = listOf(
    Kind("points", "Points") { it.points.toDouble() }, Kind("price", "Price", { money(it) }) { it.p.price }, Kind("form", "Form") { it.p.form }, Kind("ppm", "Points per million", { f1(it) }) { it.ppm }, Kind("selected", "Selected by", { "${num(it)}%" }) { it.p.selected_by },
    Kind("minutes", "Minutes") { it.t.minutes.toDouble() }, Kind("goals", "Goals") { it.t.goals.toDouble() }, Kind("assists", "Assists") { it.t.assists.toDouble() }, Kind("involved", "Goals and assists") { it.involvements.toDouble() }, Kind("per90", "Goals and assists per 90", { f1(it) }) { it.per90 },
    Kind("cs", "Clean sheets") { it.t.clean_sheets.toDouble() }, Kind("conceded", "Goals conceded") { it.t.goals_conceded.toDouble() }, Kind("saves", "Saves") { it.t.saves.toDouble() }, Kind("bonus", "Bonus points") { it.t.bonus.toDouble() }, Kind("yellow", "Yellow cards") { it.t.yellow.toDouble() }, Kind("red", "Red cards") { it.t.red.toDouble() },
    Kind("psaved", "Penalties saved") { it.t.pens_saved.toDouble() }, Kind("pmissed", "Penalties missed") { it.t.pens_missed.toDouble() }, Kind("og", "Own goals") { it.t.own_goals.toDouble() },
)
private fun kind(k: String) = KINDS.first { it.key == k }
private val LEADERS: List<Triple<String, Kind, (Line1) -> Boolean>> = listOf(
    Triple("Fantasy points", kind("points")) { true }, Triple("Goals", kind("goals")) { true }, Triple("Assists", kind("assists")) { true }, Triple("Goals and assists", kind("involved")) { true }, Triple("Clean sheets", kind("cs")) { it.p.position == "GK" || it.p.position == "DEF" }, Triple("Saves", kind("saves")) { it.p.position == "GK" },
    Triple("Form, last 3 gameweeks", kind("form")) { true }, Triple("Points per million", kind("ppm")) { true }, Triple("Goals and assists per 90 (450+ minutes)", kind("per90")) { it.t.minutes >= 450 }, Triple("Bonus points", kind("bonus")) { true }, Triple("Most selected", kind("selected")) { true }, Triple("Most expensive", kind("price")) { true },
    Triple("Minutes played", kind("minutes")) { true }, Triple("Yellow cards", kind("yellow")) { true }, Triple("Red cards", kind("red")) { true }, Triple("Penalties saved", kind("psaved")) { true }, Triple("Penalties missed", kind("pmissed")) { true }, Triple("Own goals", kind("og")) { true },
)
private fun Line1.bar(v: Double, b: Boot) = BarLine(p.name, v, "${b.club(p.club_id).short_name} · ${p.position}", p.id)

@Composable
private fun Dream(st: Stats, l: List<Line1>, week: Int?, onWeek: (Int) -> Unit) {
    val b = boot; val n = nav; val gws = st.gwPlayers.map { it.gw }.distinct().sortedDescending()
    if (gws.isEmpty()) { Note("No team yet", "The Team of the Week appears once a gameweek has been played."); return }
    val gw = week?.takeIf { it in gws } ?: gws[0]; val xi = bestXI(st.gwPlayers.filter { it.gw == gw }.mapNotNull { x -> b.player(x.id)?.let { it to x.points } }); val star = xi.maxByOrNull { it.second }
    @Composable fun pitch(x: List<Pair<Player, Int>>, s: Pair<Player, Int>?) = Pitch(POSITIONS.map { pos -> x.filter { it.first.position == pos }.map { Spot(it.first.copy(status = "a"), pos, "${it.first.id}", "${it.second} pts", badge = if (it == s) "★" else "") } }) { n.go("player/${it.key}") }
    Pick(gws.map { it to "Gameweek $it" }, gw, Modifier.fillMaxWidth(), "Gameweek", onPick = onWeek); Spacer(Modifier.height(12.dp))
    Shareable("Team of the Week, gameweek $gw", "$SITE/#/stats/dream/$gw") { pitch(xi, star) }
    if (star != null) Text("★ Player of the week: ${star.first.name} (${b.club(star.first.club_id).short_name}), ${plural(star.second, "point")}. Team total: ${xi.sumOf { it.second }}.")
    val best = bestXI(l.filter { it.points > 0 }.map { it.p to it.points }); Head("Team of the Season so far"); Shareable("Team of the Season", "$SITE/#/stats/dream") { pitch(best, null) }; Text("Team total: ${best.sumOf { it.second }} points.")
}

@Composable
private fun Game(st: Stats, l: List<Line1>) {
    val b = boot; val m = st.managers; val (g, s) = gwSeries(b, st); val last = g.lastOrNull(); fun bars(x: List<Count>) = x.mapNotNull { c -> b.player(c.id)?.let { BarLine(it.name, c.n.toDouble(), "${b.club(it.club_id).short_name} · ${it.position}", it.id) } }
    Nums(listOf("${m.teams}" to "Teams playing", num(m.avg_total ?: 0.0) to "Average total", num(m.top_total ?: 0.0) to "Top total", (m.avg_value?.let { money(it) } ?: "–") to "Average team value"), 2)
    Head("Points per gameweek"); Box1(pad = 14.dp) { Lines(g, s) }
    @Composable fun card(t: String, x: List<BarLine>, show: (Double) -> String = { num(it) }) { Head(t); Box1(pad = 14.dp) { NameBars(x, show) } }
    card("Most captained" + (last?.let { ", gameweek $it" } ?: ""), bars(st.captains.filter { it.gw == last }.sortedByDescending { it.n }.take(8))); card("Most transferred in", bars(st.moves.`in`)); card("Most transferred out", bars(st.moves.out))
    card("Chips played", CHIPS.map { (k, v) -> BarLine(v, st.chips.filter { it.chip == k }.sumOf { it.n }.toDouble()) }); card("Transfers made", st.transfers.map { BarLine("Gameweek ${it.gw}", it.n.toDouble()) })
    card("Most selected", l.filter { it.p.selected_by > 0 }.sortedByDescending { it.p.selected_by }.take(8).map { it.bar(it.p.selected_by, b) }) { "${num(it)}%" }
}

@Composable
private fun Facts(l: List<Triple<String, String, String?>>) { val n = nav; Rows(l) { (a, v, to) -> Item(to?.let { t -> { n.go(t) } }) { Soft(a, Modifier.weight(1f), 14.sp); B(v, Modifier.weight(1.4f), align = TextAlign.End) } } }

@Composable
private fun League1(l: List<Line1>, fx: List<Fixture>) {
    val b = boot; val done = fx.filter { it.finished && it.home_score != null && it.away_score != null }; val k = done.size
    if (k == 0) { Note("No statistics yet", "They appear once matches have been played."); return }
    fun Fixture.sum() = home_score!! + away_score!!
    fun Fixture.gap() = home_score!! - away_score!!
    fun pct(x: Int) = "${Math.round(x * 100.0 / k)}%"
    fun name(f: Fixture) = "${b.club(f.home_club_id).name} ${f.home_score}–${f.away_score} ${b.club(f.away_club_id).name}"
    val goals = done.sumOf { it.sum() }; val home = done.count { it.gap() > 0 }; val away = done.count { it.gap() < 0 }; val draws = k - home - away; val yellow = l.sumOf { it.t.yellow }
    Nums(listOf("$k of ${fx.size}" to "Matches played", "$goals" to "Goals", f2(goals.toDouble() / k) to "Goals per match", "${done.sumOf { (if (it.home_score == 0) 1 else 0) + (if (it.away_score == 0) 1 else 0) }}" to "Clean sheets", "$yellow" to "Yellow cards", "${l.sumOf { it.t.red }}" to "Red cards"), 2, 22.sp)
    Head("Results"); Box1(pad = 14.dp) {
        val part = listOf(Triple("Home wins", home, pal.home), Triple("Draws", draws, pal.draw), Triple("Away wins", away, pal.away))
        Row(Modifier.fillMaxWidth().height(16.dp).clip(CircleShape), Arrangement.spacedBy(2.dp)) { part.filter { it.second > 0 }.forEach { Box(Modifier.weight(it.second.toFloat()).fillMaxHeight().background(it.third)) } }; Spacer(Modifier.height(10.dp)); part.forEach { Key(it.third, "${it.first}: ${it.second} (${pct(it.second)})", Modifier.padding(vertical = 3.dp)) }
    }
    Spacer(Modifier.height(12.dp)); val both = done.count { it.home_score!! > 0 && it.away_score!! > 0 }; val over = done.count { it.sum() > 2 }; val nil = done.count { it.sum() == 0 }
    Facts(listOf(Triple("Both teams scored", "$both (${pct(both)})", null), Triple("Over 2.5 goals", "$over (${pct(over)})", null), Triple("Goalless draws", "$nil (${pct(nil)})", null)))
    val big = done.maxWith(compareBy({ kotlin.math.abs(it.gap()) }, { it.sum() })); val high = done.maxBy { it.sum() }; val table = leagueTable(b.clubs, fx); val att = table.maxBy { it.gf }; val def = table.minBy { it.ga }
    val run = b.clubs.map { c -> c to done.filter { it.has(c.id) }.sortedByDescending { millis(it.kickoff) }.takeWhile { if (it.home_club_id == c.id) it.gap() >= 0 else it.gap() <= 0 }.size }.maxBy { it.second }
    fun top(of: (Line1) -> Int, only: (Line1) -> Boolean = { true }) = l.filter { only(it) && of(it) > 0 }.maxByOrNull(of)
    Head("Records"); Facts(listOfNotNull(Triple("Biggest win", name(big), "match/${big.id}"), Triple("Most goals in a match", name(high), "match/${high.id}"), Triple("Best attack", "${att.club.name} (${att.gf} scored)", "results/club-${att.club.id}"), Triple("Best defence", "${def.club.name} (${def.ga} conceded)", "results/club-${def.club.id}"), if (run.second > 0) Triple("Longest unbeaten run now", "${run.first.name} (${plural(run.second, "game")})", "results/club-${run.first.id}") else null,
        top({ it.t.goals })?.let { Triple("Top scorer", "${it.p.name} (${it.t.goals})", "player/${it.p.id}") }, top({ it.t.assists })?.let { Triple("Most assists", "${it.p.name} (${it.t.assists})", "player/${it.p.id}") }, top({ it.t.clean_sheets }) { it.p.position == "GK" }?.let { Triple("Most clean sheets", "${it.p.name} (${it.t.clean_sheets})", "player/${it.p.id}") }))
    Head("Goals per gameweek"); Box1(pad = 14.dp) { GwBars(done.groupBy { it.gw }.toSortedMap().map { (g, x) -> g to x.sumOf { it.sum() }.toDouble() }, "goals") }
}

@Composable
private fun Clubs(l: List<Line1>, fx: List<Fixture>) {
    val b = boot; val n = nav; val table = leagueTable(b.clubs, fx); val by = l.groupBy { it.p.club_id }; val done = fx.filter { it.finished && it.home_score != null && it.away_score != null }
    fun rec(c: Int, home: Boolean): String { val m = done.filter { (if (home) it.home_club_id else it.away_club_id) == c }.map { (it.home_score!! - it.away_score!!) * if (home) 1 else -1 }; return "${m.count { it > 0 }}-${m.count { it == 0 }}-${m.count { it < 0 }}" }
    fun sheets(c: Int) = done.count { it.home_club_id == c && it.away_score == 0 || it.away_club_id == c && it.home_score == 0 }
    fun sum(c: Int, k: (Line1) -> Int) = by[c].orEmpty().sumOf(k)
    val cols = listOf(Col("#", 28.dp), Col("Club", 0.dp, true), Col("GF", 34.dp), Col("GA", 34.dp), Col("Clean sheets", 84.dp), Col("Home W-D-L", 82.dp), Col("Away W-D-L", 82.dp), Col("Yellow", 50.dp), Col("Red", 40.dp), Col("Fantasy pts", 80.dp), Col("Top scorer", 150.dp, true))
    Box1 { Grid(cols, table.size, wideMin = 150.dp, onRow = { n.go("results/club-${table[it].club.id}") }) { i, c -> val r = table[i]; val id = r.club.id; when (c) { 0 -> Text("${r.pos}"); 1 -> Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { Shirt(r.club, 22.dp); B(r.club.name, size = 14.sp, lines = 2) }; 2 -> Text("${r.gf}"); 3 -> Text("${r.ga}"); 4 -> Text("${sheets(id)}"); 5 -> Text(rec(id, true)); 6 -> Text(rec(id, false)); 7 -> Text("${sum(id) { it.t.yellow }}"); 8 -> Text("${sum(id) { it.t.red }}"); 9 -> Text("${sum(id) { it.points }}"); else -> Soft(by[id].orEmpty().filter { it.t.goals > 0 }.maxByOrNull { it.t.goals }?.let { "${it.p.name} (${it.t.goals})" } ?: "–") } } }
    Soft("Slide the table sideways for more.", Modifier.padding(top = 6.dp))
    listOf<Pair<String, (Place) -> Int>>("Goals scored" to { it.gf }, "Goals conceded" to { it.ga }, "Clean sheets" to { sheets(it.club.id) }, "Fantasy points earned" to { p -> sum(p.club.id) { it.points } }, "Yellow cards" to { p -> sum(p.club.id) { it.t.yellow } }).forEach { (t, k) -> Head(t); Box1(pad = 14.dp) { NameBars(table.map { BarLine(it.club.name, k(it).toDouble()) }.sortedByDescending { it.value }) } }
}

/* ---------- One player ---------- */

@Composable
fun PlayerScreen(id: Int) {
    val b = boot; val n = nav; val tick = LocalTick.current; val fx = LocalFixtures.current.data.orEmpty(); val stats = rememberRes<Stats>("/stats", tick).data ?: Stats(); val moves = rememberRes<List<PriceChange>>("/prices", tick).data.orEmpty(); val own = LocalTeam.current?.data
    var tab by remember { mutableStateOf("matches") }; var seg by remember { mutableStateOf("results") }; var open by remember { mutableStateOf<Int?>(null) }
    DataPage(rememberRes<PlayerPage>("/players/$id", tick)) { d ->
        val p = b.player(id) ?: d.player; val c = b.club(p.club_id); val l = b.lines(stats); val peers = l.filter { it.p.position == p.position }; val me = l.find { it.p.id == id } ?: Line1(p, Totals(id)); val t = me.t
        fun rank(of: (Line1) -> Double) = "${1 + peers.count { of(it) > of(me) }} of ${peers.size}"
        val mine = fx.filter { it.has(p.club_id) }; val done = mine.filter { it.finished && it.home_score != null && it.away_score != null }.sortedByDescending { millis(it.kickoff) }; val up = mine.filter { !it.finished && !it.started }.sortedBy { millis(it.kickoff) }; val at = d.history.associateBy { it.fixture_id }
        item {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Brush.linearGradient(listOf(hex(c.color), Color(0xFF0A1630)))).background(Color(0x55000000)).padding(16.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Shirt(c, 84.dp, p.position == "GK"); Column { Text(POS_ONE[p.position].orEmpty(), color = Color.White, fontSize = 13.sp); if (p.first.isNotEmpty()) Text(p.first, color = Color.White); H(p.last, 28.sp, color = Color.White); Text(c.name, Modifier.clickable { n.go("results/club-${c.id}") }, color = Color.White) } }
                if (p.status != "a") { Spacer(Modifier.height(10.dp)); Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Pill(STATUS[p.status].orEmpty(), Color.White, Color(0xFFA3182B)); Text(p.news.orEmpty(), color = Color.White, fontSize = 13.sp) } }
            }
            if (own?.entry != null) { Spacer(Modifier.height(10.dp)); val has = own.squad.any { it.player_id == id }; Btn(if (has) "In your squad" else "Transfers", Modifier.fillMaxWidth(), main = !has, icon = if (has) Icons.shirt else Icons.swap) { n.go(if (has) "team" else "transfers") } }
            Spacer(Modifier.height(12.dp)); Box1 { Item { Column(Modifier.weight(1f)) { H(money(p.price), 24.sp); Soft("Price") }; moves.firstOrNull { it.id == id }?.let { Column(horizontalAlignment = Alignment.End) { Change(it.by); Soft("after GW${it.gw}", size = 12.sp) } }; Column(horizontalAlignment = Alignment.End) { H("${p.total_points}", 24.sp); Soft("Points") } } }
            Spacer(Modifier.height(12.dp)); Nums(listOf(f1(if (t.apps > 0) t.points.toDouble() / t.apps else 0.0) to "Points per match\n${rank { if (it.t.apps > 0) it.points.toDouble() / it.t.apps else 0.0 }}", num(p.form) to "Form\n${rank { it.p.form }}", "${num(p.selected_by)}%" to "Selected by\n${rank { it.p.selected_by }}"), 3); Soft("Ranked among ${POS_NAME[p.position]?.lowercase()}.", Modifier.padding(top = 5.dp), 12.sp)
            if (done.isNotEmpty() || up.isNotEmpty()) { Head("Form and next matches"); Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                @Composable fun cell(f: Fixture, end: @Composable () -> Unit) = Column(Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(pal.card).clickable { n.go("match/${f.id}") }.padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) { Soft("GW${f.gw}", size = 11.sp); Shirt(b.club(f.other(p.club_id)), 26.dp); Text(b.versus(f, p.club_id), fontSize = 11.sp, lineHeight = 15.sp); Spacer(Modifier.height(3.dp)); end() }
                done.take(3).reversed().forEach { f -> cell(f) { B("${at[f.id]?.points ?: 0} pts", size = 13.sp) } }; up.take(3).forEach { f -> cell(f) { Fdr(b.difficulty(f.other(p.club_id))) } }
            } }
            Spacer(Modifier.height(10.dp)); Tabs(listOf("matches" to "Matches", "stats" to "Stats", "history" to "History"), tab) { tab = it }; Spacer(Modifier.height(12.dp))
        }
        when (tab) {
            "stats" -> item { Rows(listOfNotNull<Triple<String, String, String>>(Triple("Points", "${t.points}", rank { it.points.toDouble() }), Triple("Appearances", "${t.apps}", rank { it.t.apps.toDouble() }), Triple("Minutes", "${t.minutes}", rank { it.t.minutes.toDouble() }), Triple("Goals", "${t.goals}", rank { it.t.goals.toDouble() }), Triple("Assists", "${t.assists}", rank { it.t.assists.toDouble() }), Triple("Goals and assists per 90", f2(if (t.minutes > 0) me.involvements * 90.0 / t.minutes else 0.0), ""),
                if (p.position != "FWD") Triple("Clean sheets", "${t.clean_sheets}", rank { it.t.clean_sheets.toDouble() }) else null, if (p.position == "GK" || p.position == "DEF") Triple("Goals conceded", "${t.goals_conceded}", "") else null, if (p.position == "GK") Triple("Saves", "${t.saves}", rank { it.t.saves.toDouble() }) else null, if (p.position == "GK") Triple("Penalties saved", "${t.pens_saved}", rank { it.t.pens_saved.toDouble() }) else null,
                Triple("Penalties missed", "${t.pens_missed}", ""), Triple("Yellow cards", "${t.yellow}", ""), Triple("Red cards", "${t.red}", ""), Triple("Own goals", "${t.own_goals}", ""), Triple("Bonus points", "${t.bonus}", rank { it.t.bonus.toDouble() }), Triple("Points per million", f1(me.ppm), rank { it.ppm }))) { (a, v, r) -> Row(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) { Text(a, Modifier.weight(1f)); B(v); Soft(r, Modifier.width(78.dp), 12.sp, TextAlign.End) } } }
            "history" -> { val g = d.history.groupBy { it.gw }.toSortedMap(); item { if (g.isEmpty()) Note("No matches yet", "Points for each gameweek appear here.") else { Box1(pad = 14.dp) { GwBars(g.map { (k, x) -> k to x.sumOf { it.points }.toDouble() }, "points") }; Spacer(Modifier.height(12.dp)); var sum = 0; val rows = g.map { (k, x) -> sum += x.sumOf { it.points }; listOf(k, x.sumOf { it.minutes }, x.sumOf { it.points }, sum) }.reversed(); Box1 { Grid(listOf(Col("Gameweek", 0.dp, true), Col("Minutes", 70.dp), Col("Points", 60.dp), Col("Total", 60.dp)), rows.size, 0) { i, k -> Text("${rows[i][k]}") } } } } }
            else -> {
                item { Seg(listOf("results" to "Results", "fixtures" to "Fixtures"), seg) { seg = it }; Spacer(Modifier.height(10.dp)) }
                if (seg == "fixtures") item { if (up.isEmpty()) Note("No fixtures left", "The season is finished.") else Rows(up) { f -> Item({ n.go("match/${f.id}") }) { Column(Modifier.width(62.dp)) { B("GW${f.gw}", size = 14.sp); Soft(fmt(f.kickoff, "d MMM"), size = 12.sp) }; Shirt(b.club(f.other(p.club_id))); Text(b.versus(f, p.club_id), Modifier.weight(1f)); Fdr(b.difficulty(f.other(p.club_id))) } } }
                else item { if (done.isEmpty()) Note("No results yet", "They appear once matches have been played.") else Rows(done) { f -> val home = f.home_club_id == p.club_id; val us = if (home) f.home_score!! else f.away_score!!; val them = if (home) f.away_score!! else f.home_score!!; val s = at[f.id]; Column {
                    Item({ open = if (open == f.id) null else f.id }) { Soft("GW${f.gw}", Modifier.width(38.dp), 12.sp); Shirt(b.club(f.other(p.club_id))); Text(b.versus(f, p.club_id), Modifier.weight(1f)); Text("$us – $them", Modifier.clip(RoundedCornerShape(5.dp)).background(if (us > them) pal.win else if (us < them) pal.loss else pal.draw).padding(horizontal = 7.dp, vertical = 2.dp), color = Color.White); B("${s?.points ?: 0} pts", Modifier.width(50.dp), align = TextAlign.End); Icon(Icons.down, "More", Modifier.size(16.dp), tint = pal.soft) }
                    if (open == f.id) Column(Modifier.padding(horizontal = 12.dp).padding(bottom = 8.dp)) { if (s == null || s.minutes == 0) Soft("Did not play.") else Breakdown(s, p.position); LinkText("Match details") { n.go("match/${f.id}") } }
                } } }
            }
        }
    }
}
