package com.maravvi.fantasy

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maravvi.core.*

private class Story(val at: Long, val sign: String, val title: String, val small: String, val to: String, val picture: String? = null)
private fun posted(n: News) = fmt(n.created_at, "EEE d MMM, HH:mm") + (n.author?.let { " · $it" } ?: "")

private fun leagueStories(b: Boot, fx: List<Fixture>, news: List<News>): List<Story> = buildList {
    news.filter { it.category == "league" }.forEach { add(Story(millis(it.created_at), "📰", it.title, posted(it), "news/${it.id}", it.image_url)) }
    val done = fx.filter { it.finished && it.home_score != null && it.away_score != null }
    fun end(f: Fixture) = millis(f.finished_at ?: f.kickoff)
    done.groupBy { it.gw }.toSortedMap(compareByDescending { it }).entries.take(4).forEach { (g, l) ->
        val big = l.maxBy { kotlin.math.abs(it.home_score!! - it.away_score!!) }
        add(Story(l.maxOf(::end), "⚽", "Gameweek $g round-up: ${plural(l.sumOf { it.home_score!! + it.away_score!! }, "goal")} in ${plural(l.size, "match", "matches")}" + if (big.home_score != big.away_score) ", ${b.club(big.home_club_id).name} ${big.home_score}–${big.away_score} ${b.club(big.away_club_id).name}" else "", "Results", "fixtures/$g"))
    }
    leagueTable(b.clubs, fx).firstOrNull()?.takeIf { it.p > 0 && done.isNotEmpty() }?.let { add(Story(done.maxOf(::end), "🏆", "${it.club.name} top the table on ${plural(it.pts, "point")}", "Log table", "table")) }
}.sortedByDescending { it.at }.take(8)

private fun fantasyStories(b: Boot, st: Stats?, prices: List<PriceChange>, news: List<News>, signedIn: Boolean): List<Story> = buildList {
    val now = System.currentTimeMillis()
    news.filter { it.category == "fantasy" }.forEach { add(Story(millis(it.created_at), "📰", it.title, posted(it), "news/${it.id}", it.image_url)) }
    b.nextGw?.let { add(Story(now, "⏰", "${it.name} deadline: ${deadlineText(it.deadline)}", "Make your transfers and pick your captain", if (signedIn) "team" else "register")) }
    st?.gwPlayers?.map { it.gw }?.distinct()?.sortedDescending()?.take(3)?.forEach { g ->
        val at = b.gw(g)?.let { millis(it.deadline) } ?: now
        st.gwWinners.find { it.gw == g }?.let { add(Story(at + 2, "🥇", "${it.team_name} win Gameweek $g with ${plural(it.points, "point")}", "Top manager · ${it.manager}", "points/${it.user_id}/$g")) }
        st.gwPlayers.filter { it.gw == g }.maxByOrNull { it.points }?.let { x -> b.player(x.id)?.let { add(Story(at + 1, "⭐", "Team of the Week $g: ${it.name} leads with ${plural(x.points, "point")}", "Team of the Week", "stats/dream/$g")) } }
        st.captains.filter { it.gw == g }.maxByOrNull { it.n }?.let { x -> b.player(x.id)?.let { add(Story(at, "©️", "${it.name} was the most captained player in Gameweek $g", "Fantasy game stats", "stats/fantasy")) } }
    }
    prices.firstOrNull()?.gw?.let { g ->
        val l = prices.filter { it.gw == g }; val top = l.firstOrNull { it.by > 0 }?.let { x -> b.player(x.id)?.let { ". ${it.name} is now ${money(x.new_price)}" } }.orEmpty()
        add(Story(l.maxOf { millis(it.created_at) }, "💹", "Price changes after Gameweek $g: ${l.count { it.by > 0 }} up, ${l.count { it.by < 0 }} down$top", "Price changes", "prices"))
    }
    val out = b.players.filter { it.status in STATUS }
    if (out.isNotEmpty()) add(Story(now - 1000, "🩹", "Team news: " + STATUS.mapNotNull { (k, v) -> out.count { it.status == k }.takeIf { it > 0 }?.let { "$it ${v.lowercase()}" } }.joinToString(), out.take(3).joinToString { "${it.name} (${STATUS[it.status]})" }, "stats/players"))
}.sortedByDescending { it.at }.take(8)

@Composable
private fun Stories(l: List<Story>, empty: String) {
    val n = nav
    if (l.isEmpty()) Box1(pad = 16.dp) { Soft(empty) } else Rows(l) { s ->
        Item({ n.go(s.to) }) {
            Box(Modifier.size(52.dp).clip(RoundedCornerShape(10.dp)).background(pal.card2), Alignment.Center) { WebImage(s.picture, Modifier.fillMaxSize(), ContentScale.Crop) { Text(s.sign, fontSize = 22.sp) } }
            Column(Modifier.weight(1f)) { B(s.title); Soft(s.small, Modifier.padding(top = 2.dp), 12.sp) }
        }
    }
}

@Composable
fun LatestPage() {
    val b = boot; val n = nav; val tick = LocalTick.current; val me = Session.me; val fixtures = LocalFixtures.current; val hasTeam = LocalTeam.current?.data?.entry != null
    val news = rememberRes<List<News>>("/news", tick); val stats = rememberRes<Stats>("/stats", tick); val prices = rememberRes<List<PriceChange>>("/prices", tick)
    DataPage(fixtures, onPull = { news.reload(); stats.reload(); Session.turn++ }) { fx ->
        val next = b.nextGw
        val live = fx.find { it.state() == State.LIVE || it.state() == State.AWAITING }
        val week = live?.gw ?: b.current?.takeIf { c -> fx.any { it.gw == c && !it.finished } } ?: next?.number ?: b.current
        val list = fx.filter { it.gw == week }.sortedBy { millis(it.kickoff) }
        if (b.seasonComplete) item { Hero(Modifier.clickable { n.go("wrapped") }) { H("🎁 Season Wrapped is here", 22.sp); Text("Your ${b.seasonGameweeks} gameweeks in review: points, best players, awards and more") }; Spacer(Modifier.height(14.dp)) }
        if (me == null) item {
            Hero {
                H("Malawi's fantasy football game", 26.sp); Text("Pick 15 players from the FDH Bank Premiership, choose a captain every gameweek and beat your friends in private leagues.", Modifier.padding(vertical = 10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { WhiteBtn("Play now, it's free", Modifier.weight(1.3f)) { n.go("register") }; WhiteBtn("Log in", Modifier.weight(1f)) { n.go("login") } }
            }
            Spacer(Modifier.height(14.dp))
        }
        if (list.isNotEmpty()) item {
            val s = list.map { it.state() }; val isLive = s.any { it == State.LIVE || it == State.AWAITING }; var all by remember { mutableStateOf(false) }
            Box1 {
                Row(Modifier.fillMaxWidth().background(pal.card2).padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Soft("${b.gw(week)?.name ?: "Gameweek $week"} · ${fmt(list[0].kickoff, "EEE d MMM")}"); Row(verticalAlignment = Alignment.CenterVertically) { if (isLive) { Box(Modifier.size(10.dp).clip(CircleShape).background(pal.loss)); Spacer(Modifier.width(7.dp)) }; H(if (isLive) "Matchday live" else if (s.all { it == State.DONE }) "Full time" else if (s.any { it == State.DONE }) "In progress" else "Coming up") } }
                    LinkText("All fixtures") { n.go("fixtures/$week") }
                }
                (if (all) list else list.take(4)).forEach { Line(); MatchRow(it, true) }
                if (list.size > 4) { Line(); LinkText(if (all) "Show fewer" else "Show all matches", Modifier.align(Alignment.CenterHorizontally)) { all = !all } }
            }
        }
        if (next != null) item {
            Spacer(Modifier.height(14.dp))
            Hero {
                H(next.name, 20.sp, Modifier.fillMaxWidth(), align = TextAlign.Center); Text("Deadline: ${deadlineText(next.deadline)}", Modifier.fillMaxWidth().padding(vertical = 8.dp), textAlign = TextAlign.Center); Countdown(next.deadline)
                if (me != null) { Spacer(Modifier.height(14.dp)); if (hasTeam) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { WhiteBtn("Pick Team", Modifier.weight(1f), Icons.shirt) { n.go("team") }; WhiteBtn("Transfers", Modifier.weight(1f), Icons.swap) { n.go("transfers") } } else WhiteBtn("Pick your squad", icon = Icons.shirt) { n.go("create") } }
            }
        }
        if (next != null && next.number != week) { val up = fx.filter { it.gw == next.number }.sortedBy { millis(it.kickoff) }.take(4); if (up.isNotEmpty()) item { Head("Upcoming matches") { LinkText("All fixtures") { n.go("fixtures/${next.number}") } }; Rows(up) { MatchRow(it, true) } } }
        if (b.players.isNotEmpty()) item {
            Head("Price reveals") { LinkText("All players") { n.go("reveals") } }
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) { items(dearest(b.players).take(12), key = { it.id }) { Flyer(it, Modifier.width(158.dp)) } }
        }
        val clips = news.data.orEmpty().filter { it.category == "highlight" && it.video_url != null }
        if (clips.isNotEmpty()) item {
            val ctx = LocalContext.current; Head("Highlights")
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(clips, key = { it.id }) { c ->
                    Column(Modifier.width(230.dp).clip(cardShape).background(pal.card).clickable { openLink(ctx, c.video_url!!) }) {
                        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9).background(pal.card2), Alignment.Center) { WebImage(c.image_url ?: youTube(c.video_url)?.let { "https://i.ytimg.com/vi/$it/hqdefault.jpg" }, Modifier.fillMaxSize(), ContentScale.Crop); Text("▶", color = Color.White, fontSize = 30.sp) }
                        Column(Modifier.padding(10.dp)) { B(c.title, lines = 2); Soft(fmt(c.created_at, "EEE d MMM"), size = 12.sp) }
                    }
                }
            }
        }
        item { Head("League news"); Stories(leagueStories(b, fx, news.data.orEmpty()), "League news will appear here.") }
        item { Head("Fantasy news"); Stories(fantasyStories(b, stats.data, prices.data.orEmpty(), news.data.orEmpty(), me != null), "Fantasy news will appear here.") }
        if (fx.any { it.played }) item { Head("Log table") { LinkText("Full table") { n.go("table") } }; LogTable(leagueTable(b.clubs, fx).take(8), b.clubs.size, fx.all { it.finished }, true) }
    }
}

private fun youTube(u: String?) = Regex("(?:youtu\\.be/|v=|embed/|shorts/)([\\w-]{11})").find(u.orEmpty())?.groupValues?.get(1)

@Composable
fun NewsPage(id: Int) {
    val ctx = LocalContext.current
    DataPage(rememberRes<List<News>>("/news", LocalTick.current)) { l ->
        val x = l.find { it.id == id } ?: run { item { Note("Article not found", "It may have been removed.") }; return@DataPage }
        item {
            WebImage(x.image_url, Modifier.fillMaxWidth().aspectRatio(16f / 9).clip(cardShape), ContentScale.Crop)
            Soft(when (x.category) { "league" -> "League news"; "fantasy" -> "Fantasy news"; "highlight" -> "Highlight"; else -> "News" }, Modifier.padding(top = 12.dp), color = pal.link, weight = FontWeight.Bold)
            H(x.title, 25.sp, Modifier.padding(vertical = 6.dp)); Soft(posted(x)); Text(x.body, Modifier.padding(vertical = 14.dp), fontSize = 16.sp, lineHeight = 24.sp)
            if (x.video_url != null) Btn("Watch video", main = true) { openLink(ctx, x.video_url) }
        }
    }
}

/* ---------- Price reveals ---------- */

fun dearest(l: List<Player>) = l.sortedWith(compareByDescending<Player> { it.price }.thenByDescending { it.total_points }.thenBy { it.name })
/** The prices this person has already uncovered. */
private object Seen { val ids = mutableStateMapOf<Int, Boolean>().apply { Net.prefs.getStringSet("reveals", emptySet())!!.forEach { put(it.toInt(), true) } }; fun add(id: Int) { ids[id] = true; Net.prefs.edit().putStringSet("reveals", ids.keys.map { "$it" }.toSet()).apply() } }

@Composable
fun Flyer(p: Player, modifier: Modifier = Modifier, open: Boolean = false, big: Boolean = false) {
    val c = boot.club(p.club_id); val n = nav; val shown = open || Seen.ids[p.id] == true; val k = if (big) 1.5f else 1f
    Column(modifier.clip(RoundedCornerShape(16.dp)).background(Brush.linearGradient(listOf(hex(c.color), Color(0xFF071226)))).then(if (open) Modifier else Modifier.clickable { if (shown) n.go("reveals/${p.id}") else Seen.add(p.id) }).background(Color(0x40000000)).padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("PRICE REVEAL", Modifier.clip(CircleShape).background(Color(0xFFF5A623)).padding(horizontal = 9.dp, vertical = 2.dp), color = Color(0xFF1A1200), fontSize = (10 * k).sp, lineHeight = (14 * k).sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp)); Shirt(c, (74 * k).dp, p.position == "GK")
        Text(p.first.ifEmpty { " " }, color = Color.White, fontSize = (12 * k).sp, lineHeight = (15 * k).sp, maxLines = 1); H(p.last, (19 * k).sp, color = Color.White, lines = 1)
        Text("${c.name}\n${POS_ONE[p.position]}", Modifier.padding(vertical = 4.dp), color = Color(0xDDFFFFFF), fontSize = (11 * k).sp, lineHeight = (14 * k).sp, textAlign = TextAlign.Center)
        H(if (shown) money(p.price) else "K ?.?m", (24 * k).sp, color = Color(0xFFFFD36B)); if (!open) Text(if (shown) " " else "Tap to reveal", color = Color.White, fontSize = 11.sp, lineHeight = 14.sp)
    }
}

@Composable
fun RevealsPage(id: Int?) {
    val b = boot; val n = nav; val one = id?.let { b.player(it) }
    if (one != null) { PlainPage { item { Column(horizontalAlignment = Alignment.CenterHorizontally) { Shareable("${one.name} price", "$SITE/reveal/${one.id}", "${one.name} (${b.club(one.club_id).name}) is priced at ${money(one.price)} on Maravvi Fantasy.") { Box(Modifier.fillMaxWidth().padding(8.dp), Alignment.Center) { Flyer(one, Modifier.width(290.dp), true, true) } }; Btn("Player details") { n.go("player/${one.id}") } } } }; return }
    var q by remember { mutableStateOf("") }; var club by remember { mutableStateOf<Int?>(null) }
    val l = remember(b, q, club) { dearest(b.players).filter { (club == null || it.club_id == club) && it.name.contains(q.trim(), true) }.chunked(2) }
    PlainPage {
        item { SearchField(q, "Search player") { q = it }; Spacer(Modifier.height(8.dp)); ClubPick(club) { club = it }; Spacer(Modifier.height(12.dp)) }
        items(l, key = { it[0].id }) { r -> Row(Modifier.padding(bottom = 10.dp), Arrangement.spacedBy(10.dp)) { r.forEach { Flyer(it, Modifier.weight(1f)) }; if (r.size == 1) Spacer(Modifier.weight(1f)) } }
    }
}

@Composable fun ClubPick(value: Int?, modifier: Modifier = Modifier, onPick: (Int?) -> Unit) = Pick(listOf<Pair<Int?, String>>(null to "All clubs") + boot.clubs.sortedBy { it.name }.map { it.id to it.name }, value, modifier.fillMaxWidth(), "Club") { onPick(it) }
