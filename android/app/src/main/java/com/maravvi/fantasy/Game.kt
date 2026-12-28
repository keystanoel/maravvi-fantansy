package com.maravvi.fantasy

import com.maravvi.core.*

/* The rules of the game, worked out on the phone the same way as on the website. The server checks everything again. */

val POSITIONS = listOf("GK", "DEF", "MID", "FWD")
val POS_NAME = mapOf("GK" to "Goalkeepers", "DEF" to "Defenders", "MID" to "Midfielders", "FWD" to "Forwards")
val POS_ONE = mapOf("GK" to "Goalkeeper", "DEF" to "Defender", "MID" to "Midfielder", "FWD" to "Forward")
val STATUS = mapOf("d" to "Doubtful", "i" to "Injured", "s" to "Suspended", "u" to "Not in squad")
val CHIPS = mapOf("bench_boost" to "Bench Boost", "triple_captain" to "Triple Captain", "wildcard" to "Wildcard")
val CHIP_TEXT = mapOf("wildcard" to "Unlimited free transfers this gameweek", "bench_boost" to "Points from your bench count too", "triple_captain" to "Your captain scores triple points")

fun money(v: Double) = "K${f1(v)}m"
fun tenth(v: Double) = Math.round(v * 10) / 10.0

enum class State { UPCOMING, LIVE, AWAITING, DONE }
fun Fixture.state(now: Long = System.currentTimeMillis()) = when { finished -> State.DONE; started -> State.LIVE; millis(kickoff) <= now -> State.AWAITING; else -> State.UPCOMING }
fun Fixture.clock() = if (status == "HT") "HT" else if (elapsed != null) "$elapsed'" else "Live"

/* ---------- League table ---------- */

class FormMatch(val r: String, val f: Fixture)
class Place(val club: Club) { var pos = 0; var p = 0; var w = 0; var d = 0; var l = 0; var gf = 0; var ga = 0; var form = listOf<FormMatch>(); val gd get() = gf - ga; val pts get() = w * 3 + d
    fun add(us: Int, them: Int, f: Fixture) { p++; gf += us; ga += them; val r = if (us > them) "W" else if (us < them) "L" else "D"; when (r) { "W" -> w++; "D" -> d++; else -> l++ }; form = (form + FormMatch(r, f)).takeLast(5) } }

fun leagueTable(clubs: List<Club>, fixtures: List<Fixture>): List<Place> {
    val rows = clubs.associate { it.id to Place(it) }
    fixtures.filter { it.played }.sortedBy { millis(it.kickoff) }.forEach { f ->
        val h = rows[f.home_club_id]; val a = rows[f.away_club_id]
        if (h != null && a != null) { h.add(f.home_score!!, f.away_score!!, f); a.add(f.away_score, f.home_score, f) }
    }
    return rows.values.sortedWith(compareByDescending<Place> { it.pts }.thenByDescending { it.gd }.thenByDescending { it.gf }.thenBy { it.club.name }).also { l -> l.forEachIndexed { i, r -> r.pos = i + 1 } }
}

/* ---------- Fixtures of a club ---------- */

/** How hard a match against this club is, from 1 (easy) to 5 (hard). */
fun Boot.difficulty(opponent: Int) = (club(opponent).rating ?: 3).coerceIn(1, 5)
class Coming(val gw: Int, val label: String, val d: Int)
fun Boot.coming(fx: List<Fixture>, club: Int, from: Int, n: Int) = fx.filter { it.gw >= from && !it.finished && it.has(club) }.sortedWith(compareBy<Fixture> { it.gw }.thenBy { millis(it.kickoff) }).take(n)
    .map { Coming(it.gw, versus(it, club), difficulty(it.other(club))) }
fun Boot.versus(f: Fixture, club: Int) = "${club(f.other(club)).short_name} (${if (f.home_club_id == club) "H" else "A"})"

/* ---------- Points ---------- */

class Scored(val label: String, val value: Int, val points: Int)
fun breakdown(s: Stat, pos: String, r: Points): List<Scored> = buildList {
    if (s.minutes == 0) return@buildList
    fun add(label: String, value: Int, points: Int) { if (points != 0) add(Scored(label, value, points)) }
    add("Minutes played", s.minutes, if (s.minutes >= 60) r.minutes60 else r.minutesUnder60)
    add("Goals scored", s.goals, s.goals * (r.goal[pos] ?: 0))
    add("Assists", s.assists, s.assists * r.assist)
    if (s.minutes >= 60 && s.goals_conceded == 0) add("Clean sheet", 1, r.cleanSheet[pos] ?: 0)
    if (pos == "GK") add("Saves", s.saves, s.saves / r.savesPerPoint)
    add("Penalties saved", s.pens_saved, s.pens_saved * r.penSaved)
    add("Penalties missed", s.pens_missed, s.pens_missed * r.penMissed)
    if (pos == "GK" || pos == "DEF") add("Goals conceded", s.goals_conceded, -(s.goals_conceded / r.concededPerMinus))
    add("Yellow cards", s.yellow, s.yellow * r.yellow)
    add("Red cards", s.red, s.red * r.red)
    add("Own goals", s.own_goals, s.own_goals * r.ownGoal)
    add("Bonus", s.bonus, s.bonus)
}

/* ---------- Choosing a team ---------- */

fun Boot.validXI(ids: List<Int>): Boolean { val c = ids.groupingBy { player(it)?.position }.eachCount(); return rules.starting.all { (pos, r) -> (c[pos] ?: 0) in r[0]..r[1] } }

/** Whether two players of the squad can change places. [order] is the eleven starters, then the bench. */
fun Boot.canSwap(order: List<Int>, a: Int, b: Int): Boolean {
    if (a == b) return false
    val ia = order.indexOf(a); val ib = order.indexOf(b); val ga = player(a)?.position == "GK"; val gb = player(b)?.position == "GK"
    if (ga != gb) return false
    if (ia >= 11 && ib >= 11) return !ga
    if (ia < 11 && ib < 11) return false
    return validXI(order.swapped(ia, ib).take(11))
}
fun <T> List<T>.swapped(a: Int, b: Int) = toMutableList().also { val x = it[a]; it[a] = it[b]; it[b] = x }

/** Fills the empty places with players who fit the budget; null when no way was found. */
fun Boot.autoFill(slots: Map<String, List<Int?>>, left: (List<Int>) -> Double, random: java.util.Random = java.util.Random()): Map<String, List<Int?>>? {
    repeat(300) {
        val t = slots.mapValues { it.value.toMutableList() }
        fun ids() = t.values.flatten().filterNotNull()
        var ok = true
        fill@ for (pos in POSITIONS.reversed()) for (i in t.getValue(pos).indices) {
            if (t.getValue(pos)[i] != null) continue
            val now = ids(); val clubs = now.groupingBy { player(it)?.club_id }.eachCount()
            val room = left(now) - (t.values.flatten().count { it == null } - 1) * 4.0
            val can = players.filter { it.position == pos && it.status == "a" && it.id !in now && (clubs[it.club_id] ?: 0) < rules.maxPerClub && it.price <= room }.sortedByDescending { it.price }
            if (can.isEmpty()) { ok = false; break@fill }
            val top = can.take(maxOf(6, can.size / 2)); t.getValue(pos)[i] = top[random.nextInt(top.size)].id
        }
        if (ok && left(ids()) >= 0) return t
    }
    return null
}

/** The best eleven by points in a valid formation. */
fun bestXI(list: List<Pair<Player, Int>>): List<Pair<Player, Int>> {
    val by = list.sortedByDescending { it.second }
    val xi = mapOf("GK" to 1, "DEF" to 3, "MID" to 2, "FWD" to 1).flatMap { (pos, n) -> by.filter { it.first.position == pos }.take(n) }.toMutableList()
    val most = mapOf("DEF" to 5, "MID" to 5, "FWD" to 3)
    for (p in by) { if (xi.size >= 11) break; val m = most[p.first.position] ?: continue; if (p !in xi && xi.count { it.first.position == p.first.position } < m) xi += p }
    return xi
}

/* ---------- Statistics ---------- */

/** A player with the season's totals. */
class Line1(val p: Player, val t: Totals) {
    val points get() = t.points
    val involvements = t.goals + t.assists
    val ppm = if (p.price > 0) tenth(t.points / p.price) else 0.0
    val per90 = if (t.minutes > 0) tenth(involvements * 90.0 / t.minutes) else 0.0
}
fun Boot.lines(st: Stats): List<Line1> { val m = st.players.associateBy { it.id }; return players.map { Line1(it, m[it.id] ?: Totals(it.id)) } }
