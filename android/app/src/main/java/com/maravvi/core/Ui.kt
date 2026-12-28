package com.maravvi.core

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/* ---------- Text ---------- */

/** Headings and figures, in the app's own typeface. */
@Composable
fun H(text: String, size: TextUnit = 22.sp, modifier: Modifier = Modifier, color: Color = Color.Unspecified, weight: FontWeight = FontWeight.Bold, align: TextAlign? = null, lines: Int = Int.MAX_VALUE) =
    Text(text, modifier, color = color, fontSize = size, lineHeight = size * 1.12f, fontWeight = weight, fontFamily = headFont, textAlign = align, maxLines = lines, overflow = TextOverflow.Ellipsis)

@Composable
fun Soft(text: String, modifier: Modifier = Modifier, size: TextUnit = 13.sp, align: TextAlign? = null, color: Color = pal.soft, lines: Int = Int.MAX_VALUE, weight: FontWeight? = null) =
    Text(text, modifier, color = color, fontSize = size, lineHeight = size * 1.35f, textAlign = align, maxLines = lines, overflow = TextOverflow.Ellipsis, fontWeight = weight)

@Composable
fun B(text: String, modifier: Modifier = Modifier, size: TextUnit = 15.sp, color: Color = Color.Unspecified, align: TextAlign? = null, lines: Int = Int.MAX_VALUE) =
    Text(text, modifier, color = color, fontSize = size, lineHeight = size * 1.25f, fontWeight = FontWeight.SemiBold, textAlign = align, maxLines = lines, overflow = TextOverflow.Ellipsis)

@Composable
fun Head(title: String, right: String = "", modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) =
    Row(modifier.fillMaxWidth().padding(top = 18.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        H(title, 22.sp, Modifier.weight(1f).semantics { heading() })
        if (right.isNotEmpty()) Soft(right, Modifier.padding(start = 8.dp))
        action?.invoke()
    }

/* ---------- Boxes ---------- */

val cardShape = RoundedCornerShape(12.dp)

@Composable
fun Box1(modifier: Modifier = Modifier, pad: Dp = 0.dp, color: Color = pal.card, border: Color = pal.line, content: @Composable ColumnScope.() -> Unit) =
    Column(modifier.fillMaxWidth().clip(cardShape).background(color).border(1.dp, border, cardShape).padding(pad), content = content)

@Composable
fun Line() = Box(Modifier.fillMaxWidth().height(1.dp).background(pal.line))

/** Items one under the other in a box, with a line between them. */
@Composable
fun <T> Rows(items: List<T>, modifier: Modifier = Modifier, item: @Composable (T) -> Unit) =
    Box1(modifier) { items.forEachIndexed { i, x -> if (i > 0) Line(); item(x) } }

@Composable
fun Item(onClick: (() -> Unit)? = null, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) =
    Row(modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically, content = content)

@Composable
fun Note(title: String, text: String, button: String? = null, onClick: () -> Unit = {}) =
    Box1 {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 26.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            H(title, 21.sp, align = TextAlign.Center)
            Soft(text, Modifier.padding(top = 4.dp), 14.sp, TextAlign.Center)
            if (button != null) { Spacer(Modifier.height(14.dp)); Btn(button, onClick = onClick) }
        }
    }

@Composable
fun Tip(text: String, color: Color = pal.main) =
    Row(Modifier.fillMaxWidth().padding(bottom = 12.dp).height(IntrinsicSize.Min).clip(RoundedCornerShape(6.dp)).background(pal.tint)) {
        Box(Modifier.width(4.dp).fillMaxHeight().background(color))
        Text(text, Modifier.padding(horizontal = 12.dp, vertical = 9.dp), fontSize = 14.sp)
    }

/** Figures side by side, a few on each line. */
@Composable
fun Nums(items: List<Pair<String, String>>, perLine: Int = 4, size: TextUnit = 24.sp) =
    Box1 {
        items.chunked(perLine).forEachIndexed { i, line ->
            if (i > 0) Line()
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                line.forEachIndexed { k, (v, n) ->
                    if (k > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(pal.line))
                    Column(Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 11.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        H(v, size, align = TextAlign.Center); Soft(n, size = 12.sp, align = TextAlign.Center)
                    }
                }
                repeat(perLine - line.size) { if (items.size > perLine) Spacer(Modifier.weight(1f)) }
            }
        }
    }

/* ---------- Buttons ---------- */

@Composable
fun Btn(text: String, modifier: Modifier = Modifier, main: Boolean = false, enabled: Boolean = true, busy: Boolean = false, icon: ImageVector? = null, danger: Boolean = false, onClick: () -> Unit) {
    val bg = when { danger -> pal.loss; main -> pal.main; else -> pal.card }
    val fg = when { danger -> Color.White; main -> pal.onMain; else -> pal.ink }
    Button(onClick, modifier.heightIn(min = 46.dp), enabled = enabled && !busy, shape = RoundedCornerShape(10.dp), contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
        colors = ButtonDefaults.buttonColors(bg, fg, bg.copy(alpha = .45f), fg.copy(alpha = .55f)), border = if (main || danger) null else BorderStroke(1.dp, pal.line)) {
        if (busy) { CircularProgressIndicator(Modifier.size(18.dp), color = fg, strokeWidth = 2.dp); Spacer(Modifier.width(8.dp)) }
        else if (icon != null) { Icon(icon, null, Modifier.size(20.dp)); Spacer(Modifier.width(8.dp)) }
        Text(text, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, textAlign = TextAlign.Center)
    }
}

@Composable
fun LinkText(text: String, modifier: Modifier = Modifier, onClick: () -> Unit) =
    Text(text, modifier.clip(RoundedCornerShape(6.dp)).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 6.dp, vertical = 10.dp), color = pal.link, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)

@Composable
fun <K> Chips(options: List<Pair<K, String>>, value: K, modifier: Modifier = Modifier, onPick: (K) -> Unit) =
    Row(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { (k, n) ->
            val on = k == value
            Box(Modifier.heightIn(min = 40.dp).clip(CircleShape).background(if (on) pal.chipOn else pal.card).border(1.dp, if (on) pal.chipOn else pal.line, CircleShape)
                .clickable(role = Role.Tab) { onPick(k) }.semantics { selected = on }.padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
                Text(n, color = if (on) pal.onChip else pal.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            }
        }
    }

@Composable
fun <K> Tabs(options: List<Pair<K, String>>, value: K, onPick: (K) -> Unit) {
    val at = options.indexOfFirst { it.first == value }.coerceAtLeast(0)
    PrimaryScrollableTabRow(at, containerColor = pal.bg, contentColor = pal.ink, edgePadding = 6.dp, minTabWidth = 56.dp,
        indicator = { TabRowDefaults.PrimaryIndicator(Modifier.tabIndicatorOffset(at, matchContentSize = true), width = Dp.Unspecified, color = pal.main) }, divider = { Line() }) {
        options.forEachIndexed { i, (k, n) ->
            Tab(i == at, { onPick(k) }, Modifier.height(46.dp), selectedContentColor = pal.ink, unselectedContentColor = pal.soft) { Text(n, Modifier.padding(horizontal = 10.dp), fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1) }
        }
    }
}

@Composable
fun Pill(text: String, bg: Color = pal.tint, fg: Color = pal.ink, modifier: Modifier = Modifier) =
    Text(text, modifier.clip(RoundedCornerShape(6.dp)).background(bg).padding(horizontal = 7.dp, vertical = 2.dp), color = fg, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1)

/* ---------- Forms ---------- */

@Composable
fun Field(label: String, value: String, modifier: Modifier = Modifier, hint: String = "", password: Boolean = false, type: KeyboardType = KeyboardType.Text, last: Boolean = false, onDone: () -> Unit = {}, onChange: (String) -> Unit) =
    OutlinedTextField(value, onChange, modifier.fillMaxWidth(), label = { Text(label) }, placeholder = if (hint.isEmpty()) null else ({ Text(hint, color = pal.soft) }), singleLine = true,
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None, shape = RoundedCornerShape(10.dp),
        keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else type, imeAction = if (last) ImeAction.Done else ImeAction.Next), keyboardActions = KeyboardActions(onDone = { onDone() }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = pal.main, unfocusedBorderColor = pal.line, focusedLabelColor = pal.ink, unfocusedLabelColor = pal.soft, cursorColor = pal.main, focusedContainerColor = pal.card, unfocusedContainerColor = pal.card))

@Composable
fun SearchField(value: String, hint: String, modifier: Modifier = Modifier, onChange: (String) -> Unit) =
    OutlinedTextField(value, onChange, modifier.fillMaxWidth(), placeholder = { Text(hint, color = pal.soft) }, singleLine = true, shape = RoundedCornerShape(10.dp),
        leadingIcon = { Icon(Icons.search, null, tint = pal.soft) }, trailingIcon = if (value.isEmpty()) null else ({ IconButton({ onChange("") }) { Icon(Icons.close, "Clear", Modifier.size(18.dp)) } }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = pal.main, unfocusedBorderColor = pal.line, cursorColor = pal.main, focusedContainerColor = pal.card, unfocusedContainerColor = pal.card))

/** A choice from a list, which opens from the bottom of the screen. */
@Composable
fun <K> Pick(options: List<Pair<K, String>>, value: K, modifier: Modifier = Modifier, title: String = "Choose", group: ((K) -> String)? = null, onPick: (K) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Row(modifier.heightIn(min = 46.dp).clip(RoundedCornerShape(10.dp)).background(pal.card).border(1.dp, pal.line, RoundedCornerShape(10.dp)).clickable(role = Role.DropdownList) { open = true }.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(options.firstOrNull { it.first == value }?.second ?: title, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Icon(Icons.down, null, Modifier.size(18.dp), tint = pal.soft)
    }
    if (open) Sheet({ open = false }) { close ->
        var q by remember { mutableStateOf("") }
        val shown = options.filter { q.isBlank() || it.second.contains(q.trim(), true) }
        H(title, 20.sp, Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp))
        if (options.size > 20) SearchField(q, "Search", Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp)) { q = it }
        LazyColumn(Modifier.weight(1f, false)) {
            var last = ""
            shown.forEach { o ->
                val g = group?.invoke(o.first).orEmpty()
                if (g != last) { last = g; if (g.isNotEmpty()) item { Soft(g, Modifier.padding(start = 16.dp, top = 14.dp, bottom = 4.dp), weight = FontWeight.Bold) } }
                item {
                    Row(Modifier.fillMaxWidth().clickable { close(); onPick(o.first) }.heightIn(min = 48.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(o.second, Modifier.weight(1f), fontWeight = if (o.first == value) FontWeight.Bold else FontWeight.Normal)
                        if (o.first == value) Text("✓", color = pal.main, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(onClose: () -> Unit, color: Color = pal.bg, content: @Composable ColumnScope.(close: () -> Unit) -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val close: () -> Unit = { scope.launch { state.hide() }.invokeOnCompletion { onClose() } }
    ModalBottomSheet(onClose, sheetState = state, containerColor = color, contentColor = pal.ink, shape = RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp)) {
        Column(Modifier.padding(bottom = 14.dp)) { content(close) }
    }
}

@Composable
fun Ask(title: String, text: String, ok: String, danger: Boolean = false, onClose: () -> Unit, onOk: () -> Unit) =
    AlertDialog(onClose, title = { H(title, 22.sp) }, text = if (text.isEmpty()) null else ({ Text(text) }), containerColor = pal.card,
        confirmButton = { Btn(ok, main = !danger, danger = danger) { onClose(); onOk() } }, dismissButton = { Btn("Cancel", onClick = onClose) })

/* ---------- Pages ---------- */

@Composable
fun TopBar(title: String, sub: String = "", back: Boolean, logo: (@Composable () -> Unit)? = null, actions: @Composable RowScope.() -> Unit = {}) {
    val n = nav
    Row(Modifier.fillMaxWidth().background(pal.brand).windowInsetsPadding(WindowInsets.statusBars.union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))).height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        CompositionLocalProvider(LocalContentColor provides Color.White) {
            if (back) IconButton({ n.back() }) { Icon(Icons.back, "Back") } else { Spacer(Modifier.width(12.dp)); logo?.invoke(); Spacer(Modifier.width(10.dp)) }
            Column(Modifier.weight(1f)) {
                H(title, 21.sp, lines = 1, color = Color.White)
                if (sub.isNotEmpty()) Text(sub, fontSize = 12.sp, lineHeight = 14.sp, color = Color.White.copy(alpha = .75f), maxLines = 1)
            }
            actions()
        }
    }
}

class BarItem(val route: String, val label: String, val icon: ImageVector)

@Composable
fun BottomBar(items: List<BarItem>, now: String, onPick: (String) -> Unit) =
    Column(Modifier.fillMaxWidth().background(pal.nav)) {
        Line()
        Row(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars).height(58.dp)) {
            items.forEach { b ->
                val on = b.route == now
                Column(Modifier.weight(1f).fillMaxHeight().clickable(role = Role.Tab) { onPick(b.route) }.semantics { selected = on }, Arrangement.Center, Alignment.CenterHorizontally) {
                    Icon(b.icon, null, Modifier.size(23.dp), tint = if (on) pal.navOn else pal.soft)
                    Text(b.label, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = if (on) pal.navOn else pal.soft)
                }
            }
        }
    }

/** A page of data: loading, could not load, or the content. Pull down to refresh. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T : Any> DataPage(res: Res<T>, modifier: Modifier = Modifier, state: LazyListState = rememberLazyListState(), top: (@Composable () -> Unit)? = null, onPull: () -> Unit = {}, content: LazyListScope.(T) -> Unit) {
    var pulled by remember { mutableStateOf(false) }
    if (!res.busy) pulled = false
    PullToRefreshBox(pulled, { pulled = true; onPull(); res.reload() }, modifier.fillMaxSize()) {
        val d = res.data
        LazyColumn(Modifier.fillMaxSize(), state, PaddingValues(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 28.dp)) {
            if (top != null) item(key = "top") { top() }
            if (d == null) item(key = "wait") {
                val e = res.error
                if (e != null && !res.busy) Note(if (e.status == 0) "No connection" else "Could not load this page", if (e.status == 0) "Check your internet and try again." else e.message!!, "Try again") { res.reload() }
                else Box(Modifier.fillMaxWidth().height(220.dp), Alignment.Center) { CircularProgressIndicator(color = pal.main) }
            } else {
                if (res.saved) item(key = "saved") { Tip("No connection. This is the last saved copy.") }
                content(d)
            }
        }
    }
}

/** A page that is only text and buttons. */
@Composable
fun PlainPage(content: LazyListScope.() -> Unit) = LazyColumn(Modifier.fillMaxSize().imePadding(), contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 28.dp), content = content)

fun LazyListScope.gap(h: Dp = 14.dp) = item { Spacer(Modifier.height(h)) }

/* ---------- Tables ---------- */

class Col(val name: String, val width: Dp, val left: Boolean = false)

/** A table. The [wide] column takes the space that is left; a table that is too wide scrolls sideways. */
@Composable
fun Grid(cols: List<Col>, count: Int, wide: Int = 1, wideMin: Dp = 130.dp, modifier: Modifier = Modifier, onRow: ((Int) -> Unit)? = null, rowColor: (Int) -> Color = { Color.Transparent }, edge: (Int) -> Color = { Color.Transparent }, cell: @Composable (row: Int, col: Int) -> Unit) =
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val rest = cols.filterIndexed { i, _ -> i != wide }.fold(0.dp) { t, c -> t + c.width } + 16.dp
        val w = maxOf(maxWidth - rest, wideMin)
        val total = w + rest
        Column(if (total > maxWidth) Modifier.horizontalScroll(rememberScrollState()) else Modifier) {
            Row(Modifier.width(total).padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                cols.forEachIndexed { i, c -> Soft(c.name, Modifier.width(if (i == wide) w else c.width), 12.sp, if (c.left) TextAlign.Start else TextAlign.Center, lines = 1, weight = FontWeight.SemiBold) }
            }
            repeat(count) { r ->
                Box(Modifier.width(total).height(1.dp).background(pal.line))
                val e = edge(r)
                Row(Modifier.width(total).background(rowColor(r)).drawBehind { drawRect(e, size = Size(4.dp.toPx(), size.height)) }.then(if (onRow != null) Modifier.clickable { onRow(r) } else Modifier).heightIn(min = 44.dp).padding(horizontal = 8.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    cols.forEachIndexed { i, c -> Box(Modifier.width(if (i == wide) w else c.width), if (c.left) Alignment.CenterStart else Alignment.Center) { cell(r, i) } }
                }
            }
        }
    }

@Composable
fun Bar(part: Float, color: Color = pal.home, modifier: Modifier = Modifier, height: Dp = 6.dp) =
    Box(modifier.fillMaxWidth().height(height).clip(CircleShape).background(pal.line)) { Box(Modifier.fillMaxHeight().fillMaxWidth(part.coerceIn(0f, 1f)).background(color)) }

/** Two clubs or players compared on one figure. */
@Composable
fun Duo(name: String, a: Double, b: Double, unit: String = "") {
    val t = (a + b).takeIf { it > 0 } ?: 1.0
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            H(num(a) + unit, 18.sp, Modifier.weight(1f), color = if (a > b) pal.ink else pal.soft)
            Soft(name, size = 14.sp, color = pal.ink)
            H(num(b) + unit, 18.sp, Modifier.weight(1f), color = if (b > a) pal.ink else pal.soft, align = TextAlign.End)
        }
        Row(Modifier.padding(top = 4.dp).fillMaxWidth().height(6.dp).clip(CircleShape).background(pal.line)) {
            if (a > 0) Box(Modifier.weight((a / t).toFloat()).fillMaxHeight().background(pal.home))
            if (a > 0 && b > 0) Spacer(Modifier.width(3.dp))
            if (b > 0) Box(Modifier.weight((b / t).toFloat()).fillMaxHeight().background(pal.away))
        }
    }
}

@Composable
fun Key(color: Color, text: String, modifier: Modifier = Modifier) = Row(modifier, Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(color)); Text(text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis) }

@Composable
fun FormMark(r: String, size: Dp = 20.dp) = Box(Modifier.size(size).clip(RoundedCornerShape(4.dp)).background(when (r.lowercase()) { "w" -> pal.win; "l" -> pal.loss; else -> pal.draw }), Alignment.Center) { Text(r.uppercase(), color = Color.White, fontSize = 11.sp, lineHeight = 12.sp, fontWeight = FontWeight.Bold) }

@Composable
fun YellowCard(on: Boolean = true) = Box(Modifier.size(9.dp, 13.dp).clip(RoundedCornerShape(2.dp)).background(if (on) Color(0xFFEAB308) else Color(0xFFDC2626)))

/* ---------- Sharing and other apps ---------- */

fun toast(ctx: Context, text: String) { android.os.Handler(android.os.Looper.getMainLooper()).post { Toast.makeText(ctx.applicationContext, text, Toast.LENGTH_LONG).show() } }

fun shareText(ctx: Context, text: String) = ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))

fun openLink(ctx: Context, url: String) = try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: ActivityNotFoundException) { toast(ctx, "No app on this phone can open that.") }

/** Content that can be sent to other people as a picture, with a link. */
@Composable
fun Shareable(title: String, link: String, note: String = "", content: @Composable () -> Unit) {
    val layer = rememberGraphicsLayer()
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val bg = pal.bg
    Column {
        Column(Modifier.drawWithContent { layer.record { drawRect(bg); this@drawWithContent.drawContent() }; drawLayer(layer) }) { content() }
        Row(Modifier.fillMaxWidth(), Arrangement.End) {
            TextButton({
                scope.launch {
                    val b = layer.toImageBitmap().asAndroidBitmap()
                    val f = withContext(Dispatchers.IO) {
                        val d = File(ctx.cacheDir, "share").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                        File(d, title.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-') + ".png").also { o -> o.outputStream().use { b.copy(android.graphics.Bitmap.Config.ARGB_8888, false).compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) } }
                    }
                    val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", f)
                    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, listOf(title, note, link).filter { it.isNotEmpty() }.joinToString("\n")).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).also { it.clipData = android.content.ClipData.newRawUri("", uri) }, null))
                }
            }, colors = ButtonDefaults.textButtonColors(contentColor = pal.link)) { Icon(Icons.share, null, Modifier.size(18.dp)); Spacer(Modifier.width(6.dp)); Text("Share") }
        }
    }
}
