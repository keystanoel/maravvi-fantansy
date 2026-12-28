package com.maravvi.fantasy

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Changes the person has made but not sent yet. They stay while other pages are open. */
object Draft {
    /** The team as chosen: eleven starters in order, then the bench. */
    class Eleven(val base: List<Pick>, val order: List<Int>, val captain: Int?, val vice: Int?, val changed: Boolean)
    var eleven by mutableStateOf<Eleven?>(null)
    /** The 15 places of a squad, by position. [base] is the squad it started from. */
    class Squad(val base: List<Int>, val slots: Map<String, List<Int?>>)
    var transfers by mutableStateOf<Squad?>(null)
    var fresh by mutableStateOf<Squad?>(null)
    fun clear() { eleven = null; transfers = null; fresh = null }
}

private fun ints(l: List<Int>) = JsonArray(l.map { JsonPrimitive(it) })

/* ---------- What is shown under each player ---------- */

private val VIEWS = listOf("opponent" to "Opponent", "fdr" to "Difficulty", "price" to "Price", "selling" to "Selling price", "form" to "Form", "ownership" to "Selected by", "points" to "Total points")
private object View { var data by mutableStateOf(Net.prefs.getString("view", null) ?: "opponent"); fun set(v: String) { data = v; Net.prefs.edit().putString("view", v).apply() } }

private class Info(val b: Boot, val fx: List<Fixture>, val gw: Int, val sell: Map<Int, Double>) {
    fun text(p: Player, view: String) = when (view) {
        "price" -> money(p.price); "selling" -> money(sell[p.id] ?: p.price); "form" -> num(p.form); "ownership" -> "${num(p.selected_by)}%"; "points" -> "${p.total_points} pts"
        "fdr" -> b.coming(fx, p.club_id, gw, 3).joinToString(" ") { "${it.d}" }
        else -> b.coming(fx, p.club_id, gw, 2).filter { it.gw == gw }.joinToString { it.label }.ifEmpty { "–" }
    }
    fun fdr(p: Player, view: String) = if (view == "fdr") b.coming(fx, p.club_id, gw, 3).map { it.d } else null
}

@Composable
private fun ViewBar(mode: String, onMode: (String) -> Unit) = Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
    var open by remember { mutableStateOf(false) }
    Seg(listOf("pitch" to "Pitch", "list" to "List"), mode, onPick = onMode); Spacer(Modifier.weight(1f))
    Row(Modifier.heightIn(min = 46.dp).clip(RoundedCornerShape(10.dp)).background(pal.card).border(1.dp, pal.line, RoundedCornerShape(10.dp)).clickable { open = true }.padding(horizontal = 12.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { B(VIEWS.first { it.first == View.data }.second, size = 14.sp); Icon(Icons.down, null, Modifier.size(16.dp), tint = pal.soft) }
    if (open) Sheet({ open = false }) { close -> H("Show under each player", 21.sp, Modifier.padding(start = 16.dp, bottom = 8.dp)); VIEWS.forEach { (k, t) -> Row(Modifier.fillMaxWidth().clickable { View.set(k); close() }.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) { RadioButton(View.data == k, null, Modifier.padding(12.dp)); Text(t) } } }
}

@Composable
private fun GwHead(name: String, deadline: String) = Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { B(name, size = 16.sp); Soft("Deadline: ${deadlineText(deadline)}", Modifier.padding(top = 2.dp, bottom = 8.dp), 14.sp); Countdown(deadline) }

/* ---------- Chips ---------- */

@Composable
private fun ChipRow(list: List<String>, t: MyTeam) {
    val e = t.entry!!; val go = rememberDoing(); var ask by remember { mutableStateOf<String?>(null) }
    Row(Modifier.fillMaxWidth().padding(top = 12.dp).height(IntrinsicSize.Min), Arrangement.spacedBy(8.dp)) {
        list.forEach { c ->
            val on = t.gw.chip == c; val old = t.chipHistory.find { it.chip == c && it.gw != t.next?.number }
            val (state, act) = when {
                on -> if (c == "wildcard") "Active" to null else "Active. Cancel" to "cancel"
                old != null -> "Played GW${old.gw}" to null
                e.used(c) -> "Played" to null
                t.gw.chip != null -> "Unavailable" to null
                c == "wildcard" && e.unlimited_transfers -> "Not needed yet" to null
                else -> "Play" to "play"
            }
            Column(Modifier.weight(1f).fillMaxHeight().clip(cardShape).background(pal.card).border(if (on) 2.dp else 1.dp, if (on) Color(0xFF19C37D) else pal.line, cardShape).then(if (act != null && !go.busy) Modifier.clickable { if (act == "play") ask = c else go { chip(c, "cancel"); go.say("${CHIPS[c]} cancelled.") } } else Modifier).padding(8.dp), Arrangement.SpaceBetween, Alignment.CenterHorizontally) {
                B(CHIPS[c]!!, size = 13.sp, align = TextAlign.Center); Spacer(Modifier.height(6.dp)); Text(state, color = if (on) pal.up else if (act != null) pal.link else pal.soft, fontWeight = FontWeight.Bold, fontSize = 13.sp, lineHeight = 16.sp, textAlign = TextAlign.Center)
            }
        }
    }
    ask?.let { c -> Ask("Play ${CHIPS[c]} this gameweek?", CHIP_TEXT[c] + "." + if (c == "wildcard") " A wildcard cannot be cancelled." else " You can cancel it until the deadline.", "Play ${CHIPS[c]}", onClose = { ask = null }) { go { chip(c, "play"); go.say("${CHIPS[c]} is active.") } } }
}
private suspend fun chip(c: String, act: String) { Net.post("/my-team/chip", json("chip" to c, "action" to act)); Session.turn++ }

/* ---------- Pick team ---------- */

@Composable
fun TeamPage() = WithTeam { t ->
    val n = nav; val b = boot
    if (t.entry == null) { CreatePage(); return@WithTeam }
    val next = t.next ?: run { PlainPage { item { Note("The season is over", "Your points are still here.", "See your points") { n.go("points") } } }; return@WithTeam }
    val info = Info(b, LocalFixtures.current.data.orEmpty(), next.number, t.squad.associate { it.player_id to it.selling_price }); val go = rememberDoing()
    // A draft made from an older team is dropped
    val saved = Draft.Eleven(t.picks, t.picks.sortedBy { it.slot }.map { it.player_id }, t.picks.find { it.is_captain }?.player_id, t.picks.find { it.is_vice }?.player_id, false)
    val d = Draft.eleven?.takeIf { it.base == t.picks } ?: saved
    var mode by remember { mutableStateOf("pitch") }; var from by remember { mutableStateOf<Int?>(null) }; var open by remember { mutableStateOf<Int?>(null) }
    val known = d.order.all { b.player(it) != null } && d.order.size == 15
    fun set(order: List<Int> = d.order, c: Int? = d.captain, v: Int? = d.vice) { Draft.eleven = Draft.Eleven(t.picks, order, c, v, true) }
    fun tap(id: Int) {
        val f = from ?: run { open = id; return }
        if (id == f) { from = null; return }
        if (!b.canSwap(d.order, f, id)) { go.say("That swap breaks the formation rules."); return }
        val o = d.order.swapped(d.order.indexOf(f), d.order.indexOf(id)); var c = d.captain; var v = d.vice; val xi = o.take(11)
        if (c !in xi) c = xi.first { it != v }; if (v !in xi) v = xi.first { it != c }
        set(o, c, v); from = null
    }
    Column(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(14.dp)) {
            item { GwHead(b.gw(next.number)?.name ?: "Gameweek ${next.number}", next.deadline); ChipRow(listOf("bench_boost", "triple_captain", "wildcard"), t); ViewBar(mode) { mode = it } }
            if (!known) { item { Note("Your team could not be shown", "Pull down on the Fantasy page to load it again.") }; return@LazyColumn }
            from?.let { f -> item { Row(Modifier.fillMaxWidth().padding(bottom = 10.dp).clip(cardShape).background(Color(0x33E0A100)).padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) { Text("Tap a bright player to swap with ${b.player(f)!!.name}", Modifier.weight(1f), color = Color(0xFFFFD36B)); LinkText("Cancel") { from = null } } } }
            fun badge(id: Int) = if (id == d.captain) (if (t.gw.chip == "triple_captain") "TC" else "C") else if (id == d.vice) "V" else ""
            if (mode == "pitch") item {
                fun spot(id: Int) = b.player(id)!!.let { p -> Spot(p, p.position, "$id", info.text(p, View.data), info.fdr(p, View.data), badge(id), look = from?.let { f -> if (id == f) Look.CHOSEN else if (b.canSwap(d.order, f, id)) Look.TARGET else Look.DIM } ?: Look.PLAIN) }
                val xi = d.order.take(11)
                Shareable(t.entry.team_name, "$SITE/#/points/${t.entry.user_id}", "Gameweek ${next.number}") { Pitch(POSITIONS.map { pos -> xi.filter { b.player(it)!!.position == pos }.map(::spot) }, d.order.drop(11).map(::spot)) { tap(it.key.toInt()) } }
            } else item {
                @Composable fun list(l: List<Int>) = Rows(l) { id -> val p = b.player(id)!!; PlayerRow(p, info.text(p, View.data), { tap(id) }) { if (badge(id).isNotEmpty()) Pill(badge(id), Color.White, Color(0xFF0A1630)); if (id == from) Pill("Swapping") } }
                list(d.order.take(11)); Head("Substitutes"); list(d.order.drop(11))
            }
        }
        SaveBar { Btn(if (d.changed) "Save your team" else "Team saved", Modifier.fillMaxWidth(), main = true, enabled = d.changed && from == null, busy = go.busy) { go { Net.post("/my-team/lineup", JsonObject(mapOf("ids" to ints(d.order), "captain" to JsonPrimitive(d.captain), "vice" to JsonPrimitive(d.vice)))); Draft.eleven = Draft.Eleven(d.base, d.order, d.captain, d.vice, false); Session.turn++; go.say("Your team has been saved.") } } }
    }
    open?.let { id ->
        val p = b.player(id) ?: return@let; val starts = d.order.indexOf(id) < 11
        PlayerSheet(p, { open = null }) { close ->
            if (starts && id != d.captain) Btn("Make captain", Modifier.fillMaxWidth(), main = true) { close(); set(c = id, v = if (d.vice == id) d.captain else d.vice) }
            if (starts && id != d.vice) Btn("Make vice-captain", Modifier.fillMaxWidth()) { close(); set(c = if (d.captain == id) d.vice else d.captain, v = id) }
            Btn("Substitute", Modifier.fillMaxWidth(), icon = Icons.swap) { close(); from = id }; Btn("Player information", Modifier.fillMaxWidth()) { close(); n.go("player/$id") }
        }
    }
}

@Composable private fun SaveBar(content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth().background(pal.nav)) { Line(); Box(Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) { content() } }

@Composable
private fun PlayerSheet(p: Player, onClose: () -> Unit, content: @Composable ColumnScope.(() -> Unit) -> Unit) = Sheet(onClose) { close ->
    Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp)) {
        Row(Modifier.padding(bottom = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Shirt(boot.club(p.club_id), 46.dp, p.position == "GK"); Column(Modifier.weight(1f)) { H(p.name, 21.sp); Soft("${POS_ONE[p.position]} · ${boot.club(p.club_id).name} · ${money(p.price)}", size = 14.sp) }; StatusPill(p) }
        if (p.status != "a" && !p.news.isNullOrBlank()) Soft(p.news, size = 14.sp)
        content(close)
    }
}

/* ---------- Choosing the 15 players ---------- */

private fun Boot.empty() = POSITIONS.associateWith { pos -> List<Int?>(rules.squad[pos] ?: 0) { null } }
private fun Boot.places(ids: List<Int>): Map<String, List<Int?>> = POSITIONS.associateWith { pos -> val l = ids.filter { player(it)?.position == pos }; List(rules.squad[pos] ?: 0) { l.getOrNull(it) } }
private fun Map<String, List<Int?>>.put(pos: String, i: Int, id: Int?) = mapValues { (k, v) -> if (k == pos) v.toMutableList().also { it[i] = id } else v }
private fun Map<String, List<Int?>>.ids() = values.flatten().filterNotNull()

@Composable
fun CreatePage() = WithTeam { t ->
    val b = boot; val n = nav; val go = rememberDoing(); val next = b.nextGw; var naming by remember { mutableStateOf(false) }; var name by remember { mutableStateOf("") }; var err by remember { mutableStateOf("") }
    if (t.entry != null) { LaunchedEffect(Unit) { n.swap("team") }; return@WithTeam }
    if (next == null) { PlainPage { item { Note("Registration is closed", "The season has finished, or no gameweeks are set up yet.") } }; return@WithTeam }
    val s = Draft.fresh ?: Draft.Squad(emptyList(), b.empty())
    fun left(ids: List<Int>) = tenth(b.rules.budget - ids.sumOf { b.player(it)?.price ?: 0.0 })
    Builder(s, { Draft.fresh = it }, next, ::left, emptyMap(), "Enter squad", null, listOf("${s.slots.ids().size}/15" to "Players", money(left(s.slots.ids())) to "Budget left"), true) { naming = true }
    if (naming) Sheet({ naming = false }) { _ ->
        Column(Modifier.padding(horizontal = 16.dp).imePadding()) {
            H("Name your team", 23.sp, Modifier.padding(bottom = 12.dp)); Field("Team name", name, hint = "For example Lilongwe Legends", last = true) { name = it.take(30) }; if (err.isNotEmpty()) Text(err, Modifier.padding(top = 8.dp), color = pal.down); Spacer(Modifier.height(12.dp))
            Btn("Enter squad", Modifier.fillMaxWidth(), main = true, enabled = name.isNotBlank(), busy = go.busy) {
                go({ err = it }) { Net.post("/my-team", JsonObject(mapOf("team_name" to JsonPrimitive(name.trim()), "player_ids" to ints(s.slots.ids())))); Draft.clear(); naming = false; Session.turn++; go.say("Squad entered. Now set your line-up."); n.tab("fantasy"); n.go(Session.invite?.let { "join/$it" } ?: "team") }
            }
        }
    }
}

@Composable
fun TransfersPage() = WithTeam { t ->
    val b = boot; val n = nav; val e = t.entry; val go = rememberDoing(); var sure by remember { mutableStateOf(false) }
    if (e == null) { CreatePage(); return@WithTeam }
    val next = t.next?.let { b.gw(it.number) } ?: run { PlainPage { item { Note("The season is over", "No more transfers can be made.") } }; return@WithTeam }
    val own = t.squad.map { it.player_id }; val sell = t.squad.associate { it.player_id to it.selling_price }; val budget = e.bank + sell.values.sum()
    val s = Draft.transfers?.takeIf { it.base == own } ?: Draft.Squad(own, b.places(own))
    fun left(ids: List<Int>) = tenth(budget - ids.sumOf { sell[it] ?: b.player(it)?.price ?: 0.0 })
    val free = e.unlimited_transfers || t.gw.chip == "wildcard"; val ids = s.slots.ids(); val ins = ids.filter { it !in own }; val outs = own.filter { it !in ids }
    fun cost(k: Int) = if (free) 0 else maxOf(0, k - e.free_transfers) * b.rules.transferCost
    Builder(s, { Draft.transfers = it }, next, ::left, sell, "Next", t, listOf((if (free) "∞" else "${maxOf(0, e.free_transfers - ins.size)}") to "Free transfers", "${cost(ins.size)} pts" to "Cost", money(left(ids)) to "Budget left"), false) { sure = true }
    if (sure) Sheet({ sure = false }) { close ->
        Column(Modifier.padding(horizontal = 16.dp)) {
            H("Confirm transfers", 23.sp); Soft((if (t.gw.transfers_made > 0) "${t.gw.transfers_made} already made this gameweek · " else "") + if (free) "Free transfers this gameweek" else plural(e.free_transfers, "free transfer"), Modifier.padding(bottom = 12.dp), 14.sp)
            val pairs = POSITIONS.flatMap { pos -> outs.filter { b.player(it)?.position == pos }.zip(ins.filter { b.player(it)?.position == pos }) }
            LazyColumn(Modifier.weight(1f, false)) { item { Rows(pairs) { (o, i) -> val a = b.player(o)!!; val c = b.player(i)!!; Item { Pos(a.position); Column(Modifier.weight(1f)) { B(a.name, color = pal.down); Soft("Out · ${money(sell[o] ?: a.price)}") }; Text("→"); Column(Modifier.weight(1f)) { B(c.name, color = pal.up); Soft("In · ${money(c.price)}") } } } } }
            val k = cost(outs.size); Row(Modifier.padding(vertical = 14.dp)) { Text("Points cost", Modifier.weight(1f)); B(if (k > 0) "−$k points" else "Free", color = if (k > 0) pal.down else pal.up) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Back", Modifier.weight(1f)) { close() }
                Btn("Confirm", Modifier.weight(1f), main = true, busy = go.busy) { go { Net.post("/my-team/transfers", JsonObject(mapOf("out" to ints(outs), "in" to ints(ins)))); Draft.clear(); sure = false; Session.turn++; go.say("Transfers made."); n.swap("team") } }
            }
        }
    }
}

@Composable
private fun Builder(s: Draft.Squad, onChange: (Draft.Squad?) -> Unit, next: Gameweek, left: (List<Int>) -> Double, sell: Map<Int, Double>, ok: String, team: MyTeam?, figures: List<Pair<String, String>>, create: Boolean, onOk: () -> Unit) {
    val b = boot; val n = nav; val go = rememberDoing(); val info = Info(b, LocalFixtures.current.data.orEmpty(), next.number, sell); val ids = s.slots.ids()
    var mode by remember { mutableStateOf("pitch") }; var open by remember { mutableStateOf<Pair<String, Int>?>(null) }; var adding by remember { mutableStateOf<String?>(null) }
    fun set(m: Map<String, List<Int?>>) = onChange(Draft.Squad(s.base, m))
    val crowded = ids.groupingBy { b.player(it)?.club_id }.eachCount().any { it.value > b.rules.maxPerClub }; val changed = ids.any { it !in s.base }
    val fine = ids.size == b.rules.squadSize && left(ids) >= 0 && !crowded && (create || changed)
    fun price(p: Player) = money(if (p.id in s.base) sell[p.id] ?: p.price else p.price)
    Column(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(14.dp)) {
            item {
                GwHead(next.name, next.deadline); Spacer(Modifier.height(12.dp)); Nums(figures, figures.size, 21.sp); if (team != null) ChipRow(listOf("wildcard"), team)
                if (create || changed || ids.size < 15) Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp)) {
                    if (ids.size < 15) Btn("Auto pick", Modifier.weight(1f)) { val r = b.autoFill(s.slots, left); if (r == null) go.say("No squad fits the budget. Remove some expensive players.") else set(r) }
                    Btn(if (create) "Clear" else "Undo changes", Modifier.weight(1f), enabled = ids.isNotEmpty() || !create) { onChange(null) }
                }
                ViewBar(mode) { mode = it }
                if (crowded) Text("No more than ${b.rules.maxPerClub} players from one club.", Modifier.padding(bottom = 8.dp), color = pal.down); if (left(ids) < 0) Text("You are over the budget by ${money(-left(ids))}.", Modifier.padding(bottom = 8.dp), color = pal.down)
            }
            if (mode == "pitch") item {
                Pitch(POSITIONS.map { pos -> s.slots.getValue(pos).mapIndexed { i, id -> val p = id?.let { b.player(it) }; if (p == null) Spot(null, pos, "$pos:$i") else Spot(p, pos, "$pos:$i", info.text(p, View.data), info.fdr(p, View.data), top = price(p), look = if (!create && id !in s.base) Look.NEW else Look.PLAIN) } }) { x -> val (pos, i) = x.key.split(':'); if (x.p == null) adding = pos else open = pos to i.toInt() }
            } else POSITIONS.forEach { pos -> item { Head(POS_NAME[pos]!!); Rows(s.slots.getValue(pos).withIndex().toList()) { (i, id) -> val p = id?.let { b.player(it) }; if (p == null) Item({ adding = pos }) { Text("+  Add ${POS_ONE[pos]!!.lowercase()}", color = pal.link, fontWeight = FontWeight.SemiBold) } else PlayerRow(p, "${price(p)} · ${info.text(p, View.data)}", { open = pos to i }) { IconButton({ set(s.slots.put(pos, i, null)) }) { Icon(Icons.close, "Remove ${p.name}", Modifier.size(18.dp), tint = pal.soft) } } } } }
        }
        SaveBar { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Btn("Add player", Modifier.weight(1f), enabled = ids.size < 15) { adding = POSITIONS.first { null in s.slots.getValue(it) } }; Btn(ok, Modifier.weight(1f), main = true, enabled = fine, onClick = onOk) } }
    }
    open?.let { (pos, i) -> val p = s.slots.getValue(pos)[i]?.let { b.player(it) }; if (p == null) { open = null; return@let }; PlayerSheet(p, { open = null }) { close -> Btn("Remove", Modifier.fillMaxWidth(), danger = true) { close(); set(s.slots.put(pos, i, null)) }; Btn("Replace", Modifier.fillMaxWidth(), icon = Icons.swap) { close(); set(s.slots.put(pos, i, null)); adding = pos }; Btn("Player information", Modifier.fillMaxWidth()) { close(); n.go("player/${p.id}") } } }
    adding?.let { first -> AddSheet(first, s.slots, left, info, { adding = null }) { p -> val i = s.slots.getValue(p.position).indexOf(null); if (i >= 0) set(s.slots.put(p.position, i, p.id)) } }
}

@Composable
private fun AddSheet(first: String, slots: Map<String, List<Int?>>, left: (List<Int>) -> Double, info: Info, onClose: () -> Unit, onAdd: (Player) -> Unit) = Sheet(onClose) { close ->
    val b = boot; val n = nav; var pos by remember { mutableStateOf(first) }; var q by remember { mutableStateOf("") }; var club by remember { mutableStateOf<Int?>(null) }; var sort by remember { mutableStateOf("points") }; var max by remember { mutableStateOf<Double?>(null) }
    val open = POSITIONS.filter { null in slots.getValue(it) }
    LaunchedEffect(open) { if (open.isEmpty()) close() else if (pos !in open) pos = open.first() }
    val ids = slots.ids(); val money = left(ids); val clubs = ids.groupingBy { b.player(it)?.club_id }.eachCount()
    val list = remember(pos, q, club, sort, max, ids, b) {
        val by: (Player) -> Double = when (sort) { "price" -> ({ it.price }); "form" -> ({ it.form }); "selected" -> ({ it.selected_by }); else -> ({ it.total_points.toDouble() }) }
        b.players.filter { it.position == pos && it.id !in ids && (club == null || it.club_id == club) && it.name.contains(q.trim(), true) && (max == null || it.price <= max!!) }.sortedWith(compareByDescending(by).thenByDescending { it.price })
    }
    Column(Modifier.padding(horizontal = 14.dp).imePadding()) {
        Row(verticalAlignment = Alignment.CenterVertically) { H("Add ${POS_ONE[pos]!!.lowercase()}", 22.sp, Modifier.weight(1f)); Soft("Left: "); B(money(money)) }
        Spacer(Modifier.height(10.dp)); if (open.isNotEmpty()) Chips(open.map { it to it }, pos) { pos = it }
        SearchField(q, "Search player") { q = it }
        Row(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(6.dp)) {
            Pick(listOf<Pair<Int?, String>>(null to "All clubs") + b.clubs.sortedBy { it.name }.map { it.id to it.name }, club, Modifier.weight(1f), "Club") { club = it }
            Pick(listOf("points" to "Points", "price" to "Price", "form" to "Form", "selected" to "Selected"), sort, Modifier.weight(1f), "Sort by") { sort = it }
            Pick(listOf<Pair<Double?, String>>(null to "Any price") + listOf(4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 9.0).map { it to "Up to ${f1(it)}" }, max, Modifier.weight(1f), "Price") { max = it }
        }
    }
    LazyColumn(Modifier.weight(1f, false).fillMaxHeight()) {
        if (list.isEmpty()) item { Soft("No players match.", Modifier.padding(20.dp)) }
        items(list, key = { it.id }) { p ->
            val full = (clubs[p.club_id] ?: 0) >= b.rules.maxPerClub; val dear = p.price > money + 1e-9
            PlayerRow(p, "${info.text(p, "opponent")} · ${p.total_points} pts · ${num(p.selected_by)}%${if (full) " · club is full" else ""}", { close(); n.go("player/${p.id}") }) {
                B(f1(p.price), color = if (dear) pal.down else Color.Unspecified)
                Box(Modifier.size(42.dp).clip(RoundedCornerShape(10.dp)).background(if (full) pal.card2 else pal.main).clickable(!full, "Add ${p.name}") { onAdd(p) }, Alignment.Center) { Text("+", color = if (full) pal.soft else Color.White, fontSize = 23.sp) }
            }
            Line()
        }
    }
}
