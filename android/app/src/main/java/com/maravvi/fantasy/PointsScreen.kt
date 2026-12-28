package com.maravvi.fantasy

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*

/** Any manager's points in one gameweek, the newest when none is named. */
@Composable
fun PointsScreen(uid: Int, asked: Int?) {
    val b = boot; val n = nav; val tick = LocalTick.current; val mine = uid == Session.me?.id; val fx = LocalFixtures.current.data.orEmpty()
    val entry = rememberRes<EntryPage>("/entry/$uid", tick); val played = entry.data?.history?.map { it.number }.orEmpty(); val gw = asked ?: played.lastOrNull()
    if ((entry.error?.status ?: 0) == 404) { PlainPage { item { Note("No team yet this season", if (mine) "Pick 15 players to enter the game." else "This manager has not picked a squad.", if (mine) "Pick your squad" else null) { n.go("create") } } }; return }
    if (gw == null) { DataPage(entry) { d -> item { Note(d.entry.team_name, "Points will show here after the first deadline.", if (mine) "Pick team" else null) { n.go("team") } } }; return }
    val res = rememberRes<PointsPage>("/points/$uid/$gw", tick); val top = rememberRes<Stats>("/stats", tick).data?.gwWinners?.find { it.gw == gw }
    var mode by remember { mutableStateOf("pitch") }; var open by remember { mutableStateOf<PickPoints?>(null) }
    DataPage(res, onPull = { entry.reload() }) { d ->
        val g = b.gw(gw); val row = entry.data?.history?.find { it.number == gw }; val name = entry.data?.entry?.team_name.orEmpty()
        val start = d.picks.filter { it.slot <= 11 && !it.autoSubOut || it.autoSubIn }; val bench = (d.picks - start.toSet()).sortedBy { it.slot }
        fun shown(p: PickPoints) = if (p in start || d.chip == "bench_boost") p.points * maxOf(1, p.multiplier) else p.points
        fun badge(p: PickPoints) = if (p.is_captain) (if (d.chip == "triple_captain") "TC" else "C") else if (p.is_vice) "V" else ""
        item {
            Hero {
                Column(Modifier.fillMaxWidth().then(Modifier.clickable { n.go("history/$uid") }), horizontalAlignment = Alignment.CenterHorizontally) { H(name, 23.sp, align = TextAlign.Center); Text("${entry.data?.entry?.manager.orEmpty()} · See history", fontSize = 13.sp) }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    val i = played.indexOf(gw); fun to(k: Int) = n.swap("points/$uid/${played[k]}")
                    IconButton({ to(i - 1) }, enabled = i > 0) { if (i > 0) Icon(Icons.back, "Previous gameweek") }; H(g?.name ?: "Gameweek $gw", 19.sp, Modifier.weight(1f), align = TextAlign.Center); IconButton({ to(i + 1) }, enabled = i >= 0 && i < played.lastIndex) { if (i >= 0 && i < played.lastIndex) Icon(Icons.next, "Next gameweek") }
                }
                Row(verticalAlignment = Alignment.Bottom) { Figure(g?.avg?.let { num(it) } ?: "–", "Average", 26); Figure("${d.points}", "Points", 48); Figure((g?.highest ?: top?.points)?.toString() ?: "–", "Highest", 26, if (top != null) ({ n.go("points/${top.user_id}/$gw") }) else null) }
                Text(listOfNotNull(d.chip?.let { CHIPS[it] }, row?.rank?.let { "Gameweek rank $it" }, plural(d.transfersMade, "transfer") + if (d.transferCost > 0) " (−${d.transferCost})" else "", "bench ${d.benchPoints} pts").joinToString(" · "), Modifier.fillMaxWidth().padding(top = 12.dp), fontSize = 13.sp, textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(12.dp)); Seg(listOf("pitch" to "Pitch", "list" to "List"), mode) { mode = it }; Spacer(Modifier.height(10.dp))
        }
        if (mode == "pitch") item {
            fun spot(p: PickPoints) = Spot(b.player(p.player_id)?.copy(status = "a") ?: Player(p.player_id, name = p.name, position = p.position), p.position, "${p.player_id}", "${shown(p)}" + if (p.autoSubIn) " ↑" else if (p.autoSubOut) " ↓" else "", null, badge(p), look = if (p.autoSubIn) Look.IN else if (p.autoSubOut) Look.OUT else Look.PLAIN)
            Shareable("$name ${g?.name.orEmpty()}", "$SITE/#/points/$uid/$gw", "${d.points} points") { Pitch(POSITIONS.map { pos -> start.filter { it.position == pos }.map(::spot) }, bench.map(::spot)) { s -> open = d.picks.find { "${it.player_id}" == s.key } } }
            Soft("Tap a player to see how the points were made." + if (d.picks.any { it.autoSubIn }) " ↑ came in from the bench, ↓ did not play." else "")
        } else item {
            @Composable fun list(l: List<PickPoints>) = Rows(l) { p -> Item({ open = p }) { Pos(p.position); Column(Modifier.weight(1f)) { B(p.name, lines = 1); Soft("${p.club} · ${p.minutes} min" + if (p.autoSubIn) " · came in" else if (p.autoSubOut) " · did not play" else "") }; if (badge(p).isNotEmpty()) Pill(badge(p), Color.White, Color(0xFF0A1630)); H("${shown(p)}", 20.sp) } }
            list(start); Head("Substitutes"); list(bench)
        }
        val m = fx.filter { it.gw == gw }.sortedBy { millis(it.kickoff) }; if (m.isNotEmpty()) item { Head("${g?.name ?: "Gameweek $gw"} matches"); Rows(m) { MatchRow(it, true) } }
    }
    open?.let { p -> Sheet({ open = null }) { close -> Column(Modifier.padding(horizontal = 16.dp)) {
        H(p.name, 23.sp); Soft("${POS_ONE[p.position]} · ${p.club}" + if (p.is_captain) " · captain" else if (p.is_vice) " · vice-captain" else "", Modifier.padding(bottom = 12.dp), 14.sp)
        val r = rememberRes<PlayerPage>("/players/${p.player_id}", tick); val l = r.data?.history?.filter { it.gw == gw }
        if (l == null) Box(Modifier.fillMaxWidth().height(90.dp), Alignment.Center) { if (r.error != null) Soft(r.error!!.message!!) else CircularProgressIndicator() } else if (l.none { it.minutes > 0 }) Soft("Did not play.", size = 15.sp) else l.forEach { Breakdown(it, p.position) }
        if (p.multiplier > 1) Text("× ${p.multiplier} as ${if (p.multiplier == 3) "triple captain" else "captain"} = ${p.points * p.multiplier} points", Modifier.padding(top = 10.dp))
        Spacer(Modifier.height(14.dp)); Btn("Full player profile", Modifier.fillMaxWidth()) { close(); n.go("player/${p.player_id}") }
    } } }
}

@Composable
fun Breakdown(s: Stat, pos: String) = Box1 {
    breakdown(s, pos, boot.rules.points).forEach { x -> Row(Modifier.padding(horizontal = 14.dp, vertical = 7.dp)) { Text(x.label, Modifier.weight(1f)); Text("${x.value}", Modifier.width(50.dp), textAlign = TextAlign.End, color = pal.soft); B("${x.points}", Modifier.width(50.dp), align = TextAlign.End) } }
    Line(); Row(Modifier.padding(horizontal = 14.dp, vertical = 9.dp)) { B("Total", Modifier.weight(1f)); B("${s.points}") }
}
