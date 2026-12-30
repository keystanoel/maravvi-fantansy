package com.maravvi.fantasy

import android.content.Context
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

const val SITE = "https://fantasy.maravvi.com"

/** Sends one thing at a time to the server, and shows what went wrong. */
class Doing(private val scope: CoroutineScope, private val ctx: Context) {
    var busy by mutableStateOf(false); private set
    operator fun invoke(onFail: ((String) -> Unit)? = null, block: suspend () -> Unit) {
        if (busy) return
        busy = true
        scope.launch {
            try { block() } catch (e: CancellationException) { throw e } catch (e: Exception) { val m = (e as? ApiError)?.message ?: "Something went wrong. Try again."; if (onFail != null) onFail(m) else toast(ctx, m) } finally { busy = false }
        }
    }
    fun say(text: String) = toast(ctx, text)
}
@Composable fun rememberDoing(): Doing { val s = rememberCoroutineScope(); val c = LocalContext.current; return remember { Doing(s, c) } }

/* ---------- Small signs ---------- */

@Composable fun Shirt(club: Club, size: Dp = 26.dp, keeper: Boolean = false) = Kit(if (keeper) Color(0xFFF2C500) else hex(club.color), if (keeper) Color(0xFF222222) else hex(club.color2, Color.White), size)

private val POS_COLOR = mapOf("GK" to Color(0xFFA86300), "DEF" to Color(0xFF087A49), "MID" to Color(0xFF1A6FD1), "FWD" to Color(0xFFC0283C))
@Composable fun Pos(pos: String) = Box(Modifier.width(38.dp).clip(RoundedCornerShape(4.dp)).background(POS_COLOR[pos] ?: pal.soft).padding(vertical = 2.dp), Alignment.Center) { Text(pos, color = Color.White, fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold) }

fun fdrColor(d: Int) = Color(when (d) { 1, 2 -> 0xFF2EE88B; 3 -> 0xFFE6E9EF; 4 -> 0xFFFF5A74; else -> 0xFF8A0D2F })
fun fdrInk(d: Int) = if (d >= 5) Color.White else Color(0xFF0A1630)
@Composable fun Fdr(d: Int, text: String = "$d", modifier: Modifier = Modifier) = Text(text, modifier.clip(RoundedCornerShape(5.dp)).background(fdrColor(d)).padding(horizontal = 7.dp, vertical = 3.dp), color = fdrInk(d), fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 1)

@Composable fun Tone(text: String, good: Boolean?) = Pill(text, when (good) { true -> Color(0x3319C37D); false -> Color(0x38D6293E); null -> Color(0x33E0A100) }, when (good) { true -> Color(0xFF6EE7B7); false -> Color(0xFFFF9AA8); null -> Color(0xFFFFD36B) })
@Composable fun StatusPill(p: Player) { if (p.status != "a") Tone(STATUS[p.status] ?: "", if (p.status == "d") null else false) }
@Composable fun Change(by: Double) = Text("${if (by > 0) "▲" else "▼"} ${f1(kotlin.math.abs(by))}", color = if (by > 0) pal.up else pal.down, fontWeight = FontWeight.Bold, fontSize = 14.sp)
@Composable fun Forms(l: List<FormMatch>) = Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) { l.forEach { FormMark(it.r, 19.dp) } }

/** Counts down to a moment, second by second. */
@Composable
fun Countdown(iso: String, modifier: Modifier = Modifier) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(iso) { while (true) { now = System.currentTimeMillis(); delay(1000 - now % 1000) } }
    val s = (millis(iso) - now) / 1000
    val parts = if (s <= 0) listOf("Deadline passed") else listOfNotNull((s / 86400).takeIf { it > 0 }?.let { "${it}d" }, "%02dh".format(s % 86400 / 3600), "%02dm".format(s % 3600 / 60), "%02ds".format(s % 60))
    Row(modifier.fillMaxWidth(), Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally)) { parts.forEach { Text(it, Modifier.clip(RoundedCornerShape(6.dp)).background(Color(0x40000000)).padding(horizontal = 9.dp, vertical = 4.dp), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp) } }
}
fun deadlineText(iso: String) = fmt(iso, "EEEE d MMM 'at' HH:mm")

/* ---------- Panels ---------- */

/** The bright panel at the top of a page. */
@Composable
fun Hero(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) =
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(pal.hero!!).drawBehind { drawCircle(Color(0x12FFFFFF), 120.dp.toPx(), Offset(size.width - 20.dp.toPx(), 10.dp.toPx()), style = Stroke(36.dp.toPx())) }.padding(18.dp)) {
        androidx.compose.runtime.CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides Color.White) { content() }
    }
@Composable
fun WhiteBtn(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, onClick: () -> Unit) =
    Row(modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(Color.White).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 8.dp), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
        val c = Color(0xFF0A2A66); if (icon != null) Icon(icon, null, Modifier.size(20.dp), tint = c); Text(text, color = c, fontWeight = FontWeight.Bold, fontSize = 15.sp, textAlign = TextAlign.Center)
    }
@Composable fun HeroLine() = Box(Modifier.padding(vertical = 14.dp).fillMaxWidth().height(1.dp).background(Color(0x40FFFFFF)))

/** A list of pages to open. */
@Composable
fun Menu(title: String?, items: List<Triple<String, String, String>>) { // title, small text, address
    val n = nav
    if (title != null) Head(title) else Spacer(Modifier.height(14.dp))
    Rows(items) { (t, sub, to) -> Item({ n.go(to) }) { Column(Modifier.weight(1f)) { B(t); if (sub.isNotEmpty()) Soft(sub) }; Icon(Icons.next, null, Modifier.size(18.dp), tint = pal.soft) } }
}

@Composable
fun Seg(options: List<Pair<String, String>>, value: String, modifier: Modifier = Modifier, onPick: (String) -> Unit) =
    Row(modifier.clip(RoundedCornerShape(10.dp)).background(pal.card).border(1.dp, pal.line, RoundedCornerShape(10.dp)).padding(3.dp)) {
        options.forEach { (k, t) -> val on = k == value; Box(Modifier.heightIn(min = 40.dp).clip(RoundedCornerShape(8.dp)).background(if (on) Color.White else Color.Transparent).clickable { onPick(k) }.padding(horizontal = 16.dp), Alignment.Center) { Text(t, color = if (on) pal.onChip else pal.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) } }
    }

/* ---------- Matches and players in a list ---------- */

@Composable
fun MatchRow(f: Fixture, date: Boolean = false) {
    val b = boot; val n = nav; val s = f.state(); val h = b.club(f.home_club_id); val a = b.club(f.away_club_id)
    Row(Modifier.fillMaxWidth().clickable { n.go("match/${f.id}") }.heightIn(min = 56.dp).padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        B(h.name, Modifier.weight(1f), 14.sp, align = TextAlign.End, lines = 2); Spacer(Modifier.width(7.dp)); Shirt(h)
        Column(Modifier.width(76.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            if (f.played) Text("${f.home_score} – ${f.away_score}", Modifier.clip(RoundedCornerShape(6.dp)).background(if (s == State.LIVE) pal.loss else pal.card2).padding(horizontal = 9.dp, vertical = 3.dp), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            else H(hhmm(f.kickoff), 16.sp)
            val small = when { f.status == "PST" -> "Postponed"; s == State.LIVE -> f.clock(); s == State.AWAITING -> "Kicked off"; s == State.DONE -> if (date) fmt(f.kickoff, "d MMM") else "FT"; else -> if (date) fmt(f.kickoff, "EEE d MMM") else "" }
            if (small.isNotEmpty()) Text(small, fontSize = 11.sp, lineHeight = 14.sp, color = if (s == State.LIVE) pal.live else pal.soft, fontWeight = FontWeight.SemiBold)
        }
        Shirt(a); Spacer(Modifier.width(7.dp)); B(a.name, Modifier.weight(1f), 14.sp, lines = 2)
    }
}

@Composable
fun PlayerRow(p: Player, small: String = "", onClick: (() -> Unit)? = null, right: @Composable RowScope.() -> Unit = {}) {
    val b = boot; val n = nav; val c = b.club(p.club_id)
    Item(onClick ?: { n.go("player/${p.id}") }) {
        Pos(p.position); Shirt(c, 24.dp, p.position == "GK")
        Column(Modifier.weight(1f)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { B(p.name, Modifier.weight(1f, false), lines = 1); StatusPill(p) }
            Soft("${c.short_name} · ${small.ifEmpty { money(p.price) }}", lines = 1)
        }
        right()
    }
}

/** The log table, whole or only the main columns. */
@Composable
fun LogTable(list: List<Place>, clubs: Int, over: Boolean, short: Boolean = false, mark: Set<Int> = emptySet()) {
    val n = nav; val tint = pal.tint
    val cols = if (short) listOf(Col("#", 28.dp), Col("Club", 0.dp, true), Col("P", 30.dp), Col("GD", 38.dp), Col("Pts", 38.dp))
        else listOf(Col("#", 24.dp), Col("Club", 0.dp, true), Col("P", 23.dp), Col("W", 23.dp), Col("D", 23.dp), Col("L", 23.dp), Col("GD", 33.dp), Col("Pts", 33.dp), Col("GF", 32.dp), Col("GA", 32.dp), Col("Form", 112.dp))
    Box1 {
        Grid(cols, list.size, onRow = { n.go("results/club-${list[it].club.id}") }, rowColor = { if (list[it].club.id in mark) tint else Color.Transparent },
            edge = { val r = list[it]; if (r.pos <= 3) Color(0xFF19C37D) else if (r.pos > clubs - 3) Color(0xFFD6293E) else Color.Transparent }) { i, c ->
            val r = list[i]
            when (cols[c].name) {
                "#" -> Text("${r.pos}")
                "Club" -> Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) { Shirt(r.club, 23.dp); Column { B(r.club.name, size = 14.sp, lines = 2); if (r.pos == 1 && r.p > 0) Text(if (over) "🏆 Champions" else "🏆 Leaders", fontSize = 11.sp, lineHeight = 13.sp, color = Color(0xFFFFD36B), fontWeight = FontWeight.Bold) } }
                "P" -> Text("${r.p}"); "W" -> Text("${r.w}"); "D" -> Text("${r.d}"); "L" -> Text("${r.l}"); "GF" -> Text("${r.gf}"); "GA" -> Text("${r.ga}")
                "GD" -> Text((if (r.gd > 0) "+" else "") + r.gd); "Pts" -> B("${r.pts}"); else -> Forms(r.form)
            }
        }
    }
}

/* ---------- The pitch ---------- */

/** One place on the pitch: a player, or an empty place for [pos]. */
class Spot(val p: Player?, val pos: String, val key: String, val sub: String = "", val fdr: List<Int>? = null, val badge: String = "", val top: String = "", val look: Look = Look.PLAIN)
enum class Look { PLAIN, CHOSEN, TARGET, DIM, NEW, IN, OUT }

@Composable
fun Pitch(rows: List<List<Spot>>, bench: List<Spot>? = null, onTap: (Spot) -> Unit) = Column {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Brush.verticalGradient(listOf(Color(0xFF13A85A), Color(0xFF0F9A52), Color(0xFF0C8D4B)))).drawBehind {
        val w = size.width; val h = size.height; val c = Color(0x55FFFFFF); val s = Stroke(1.5.dp.toPx())
        fun r(x: Float, y: Float, x2: Float, y2: Float) = drawRect(c, Offset(w * x, h * y), Size(w * (x2 - x), h * (y2 - y)), style = s)
        r(.03f, .015f, .97f, .985f); r(.22f, .015f, .78f, .19f); r(.36f, .015f, .64f, .08f)
        drawLine(c, Offset(w * .03f, h * .69f), Offset(w * .97f, h * .69f), s.width); drawCircle(c, w * .13f, Offset(w * .5f, h * .69f), style = s)
    }.padding(vertical = 12.dp, horizontal = 4.dp), Arrangement.spacedBy(10.dp)) { rows.forEach { r -> SpotRow(r, false, onTap) } }
    if (bench != null) Column(Modifier.padding(top = 8.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(pal.card2).padding(vertical = 8.dp, horizontal = 4.dp)) {
        Text("Substitutes", Modifier.fillMaxWidth().padding(bottom = 4.dp), color = Color(0xFF9BE7C4), fontSize = 12.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center); SpotRow(bench, true, onTap)
    }
}

@Composable
private fun SpotRow(r: List<Spot>, label: Boolean, onTap: (Spot) -> Unit) = Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally)) {
    r.forEach { s -> Column(Modifier.weight(1f, false).widthIn(max = 74.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { if (label && s.p != null) Text(s.p.position, color = Color(0xFFCFE2FF), fontSize = 12.sp, fontWeight = FontWeight.Bold); SpotCard(s) { onTap(s) } } }
}

@Composable
private fun SpotCard(s: Spot, onTap: () -> Unit) {
    val shape = RoundedCornerShape(7.dp)
    val edge = when (s.look) { Look.CHOSEN -> Color(0xFFFFD36B); Look.TARGET -> Color.White; Look.NEW, Look.IN -> Color(0xFF7DF5C0); Look.OUT -> Color(0xFFFF9AA8); else -> Color.Transparent }
    Column(Modifier.fillMaxWidth().alpha(if (s.look == Look.DIM) .45f else 1f).clip(shape).border(if (edge == Color.Transparent) 0.dp else 2.dp, edge, shape).clickable(onClick = onTap)
        .semantics { contentDescription = s.p?.let { "${it.name}, ${s.sub}" } ?: "Add ${POS_ONE[s.pos]}" }) {
        Box(Modifier.fillMaxWidth().height(if (s.top.isNotEmpty() || s.p == null) 60.dp else 46.dp).background(Color(0xFF0D7A42))) {
            if (s.p == null) Text("+", Modifier.align(Alignment.Center), color = Color.White, fontSize = 28.sp) else {
                if (s.top.isNotEmpty()) Text(s.top, Modifier.align(Alignment.TopCenter).padding(top = 1.dp), color = Color.White, fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold)
                Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 2.dp)) { Shirt(boot.club(s.p.club_id), 40.dp, s.p.position == "GK") }
                if (s.badge.isNotEmpty()) Box(Modifier.padding(3.dp).defaultMinSize(19.dp, 19.dp).clip(CircleShape).background(Color(0xFF0A1630)).border(1.dp, Color.White, CircleShape), Alignment.Center) { Text(s.badge, color = Color.White, fontSize = if (s.badge.length > 1) 9.sp else 11.sp, lineHeight = 12.sp, fontWeight = FontWeight.Bold) }
                if (s.p.status != "a") Box(Modifier.align(Alignment.TopEnd).padding(3.dp).size(17.dp).clip(CircleShape).background(if (s.p.status == "d") Color(0xFFE0A100) else Color(0xFFD6293E)), Alignment.Center) { Text("!", color = if (s.p.status == "d") Color.Black else Color.White, fontSize = 11.sp, lineHeight = 12.sp, fontWeight = FontWeight.Bold) }
            }
        }
        Text(s.p?.last ?: s.pos, Modifier.fillMaxWidth().background(Color.White).padding(horizontal = 2.dp, vertical = 2.dp), color = Color(0xFF0A1630), fontSize = 12.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (!s.fdr.isNullOrEmpty()) Row(Modifier.fillMaxWidth().height(18.dp)) { s.fdr.forEach { d -> Box(Modifier.weight(1f).fillMaxHeight().background(fdrColor(d)), Alignment.Center) { Text("$d", color = fdrInk(d), fontSize = 11.sp, lineHeight = 13.sp, fontWeight = FontWeight.Bold) } } }
        else Text(if (s.p == null) "Add" else s.sub.ifEmpty { "–" }, Modifier.fillMaxWidth().height(18.dp).background(Color(0xFF0A1A3A)).padding(horizontal = 1.dp, vertical = 2.dp), color = Color.White, fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/* ---------- Charts ---------- */

class BarLine(val name: String, val value: Double, val sub: String = "", val id: Int? = null)

/** Names with a bar and a figure, longest first. */
@Composable
fun NameBars(items: List<BarLine>, show: (Double) -> String = { num(it) }) {
    val n = nav; val most = items.maxOfOrNull { it.value }?.takeIf { it > 0 } ?: 1.0
    if (items.isEmpty()) Soft("Nothing to show yet.", Modifier.padding(vertical = 6.dp))
    items.forEach { x ->
        Column(Modifier.fillMaxWidth().then(if (x.id != null) Modifier.clickable { n.go("player/${x.id}") } else Modifier).padding(vertical = 6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) { Text(x.name, Modifier.weight(1f, false), fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis); if (x.sub.isNotEmpty()) Soft("  ${x.sub}", lines = 1) }
                B(show(x.value), Modifier.padding(start = 8.dp))
            }
            Spacer(Modifier.height(4.dp)); Bar((x.value / most).toFloat())
        }
    }
}

/** Upright bars, one for each gameweek. Tap one to read it. */
@Composable
fun GwBars(items: List<Pair<Int, Double>>, unit: String, best: Int? = null) {
    if (items.isEmpty()) return
    var at by remember(items.size) { mutableIntStateOf(items.lastIndex) }
    val most = maxOf(1.0, items.maxOf { it.second })
    val x = items[at.coerceIn(items.indices)]
    Soft("Gameweek ${x.first}: ${num(x.second)} $unit", Modifier.padding(bottom = 8.dp), color = pal.ink, weight = FontWeight.SemiBold)
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).height(130.dp), Arrangement.spacedBy(3.dp), Alignment.Bottom) {
        items.forEachIndexed { i, (gw, v) ->
            Column(Modifier.width(26.dp).fillMaxHeight().clickable { at = i }, Arrangement.Bottom, Alignment.CenterHorizontally) {
                Box(Modifier.fillMaxWidth().weight(1f), Alignment.BottomCenter) { Box(Modifier.padding(horizontal = 2.dp).fillMaxWidth().fillMaxHeight((v / most).toFloat().coerceIn(.02f, 1f)).clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp)).background(if (i == at) Color.White else if (gw == best) pal.away else pal.home)) }
                Soft("$gw", size = 11.sp)
            }
        }
    }
}

class Series(val name: String, val color: Color, val values: List<Double?>)

/** Lines over the gameweeks. Tap a gameweek to read the figures. */
@Composable
fun Lines(labels: List<Int>, series: List<Series>) {
    if (labels.isEmpty()) { Soft("No gameweeks played yet."); return }
    var at by remember(labels.size) { mutableIntStateOf(labels.lastIndex) }
    val i = at.coerceIn(labels.indices); val line = pal.line; val soft = pal.soft; val tm = rememberTextMeasurer(); val card = pal.card
    B("Gameweek ${labels[i]}", size = 14.sp)
    Row(Modifier.padding(top = 4.dp, bottom = 10.dp).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(16.dp)) { series.forEach { s -> Key(s.color, "${s.name} ${s.values[i]?.let { num(it) } ?: "–"}") } }
    val most = maxOf(10.0, series.flatMap { it.values }.filterNotNull().maxOrNull() ?: 0.0); val top = Math.ceil(most / 20) * 20
    Box(Modifier.fillMaxWidth().height(190.dp)) {
        Canvas(Modifier.fillMaxSize().semantics { contentDescription = series.joinToString(". ") { s -> "${s.name}: " + s.values.joinToString { it?.let { v -> num(v) } ?: "none" } } }) {
            val left = 30.dp.toPx(); val foot = 20.dp.toPx(); val w = size.width - left - 8.dp.toPx(); val h = size.height - foot - 6.dp.toPx(); val step = if (labels.size > 1) w / (labels.size - 1) else 0f
            fun x(k: Int) = left + if (labels.size > 1) k * step else w / 2
            fun y(v: Double) = 6.dp.toPx() + h * (1 - (v / top).toFloat())
            val st = TextStyle(color = soft, fontSize = 11.sp)
            for (g in 0..4) { val v = top * g / 4; drawLine(line, Offset(left, y(v)), Offset(left + w, y(v)), 1.dp.toPx()); drawText(tm, num(v), Offset(0f, y(v) - 8.dp.toPx()), st) }
            val every = (labels.size / 8) + 1
            labels.forEachIndexed { k, l -> if (k % every == 0) { val t = tm.measure("$l", st); drawText(t, topLeft = Offset(x(k) - t.size.width / 2, size.height - foot + 4.dp.toPx())) } }
            drawLine(soft, Offset(x(i), 6.dp.toPx()), Offset(x(i), 6.dp.toPx() + h), 1.dp.toPx())
            series.forEach { s ->
                val p = Path(); var open = false
                s.values.forEachIndexed { k, v -> if (v == null) open = false else { if (open) p.lineTo(x(k), y(v)) else p.moveTo(x(k), y(v)); open = true } }
                drawPath(p, s.color, style = Stroke(2.5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                s.values.forEachIndexed { k, v -> if (v != null && (labels.size < 12 || k == i)) { drawCircle(card, 5.5.dp.toPx(), Offset(x(k), y(v))); drawCircle(s.color, 4.dp.toPx(), Offset(x(k), y(v))) } }
            }
        }
        Row(Modifier.fillMaxSize().padding(start = 30.dp, end = 8.dp)) { labels.indices.forEach { k -> Box(Modifier.weight(1f).fillMaxHeight().clickable { at = k }) } }
    }
}
