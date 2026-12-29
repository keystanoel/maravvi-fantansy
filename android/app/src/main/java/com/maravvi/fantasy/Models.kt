package com.maravvi.fantasy

import kotlinx.serialization.Serializable

/* The names are the server's own. */

@Serializable data class User(val id: Int, val email: String = "", val name: String = "", val phone: String? = null)
@Serializable data class Me(val user: User? = null, val sessionEnded: Boolean = false)
@Serializable data class AuthConfig(val googleClientId: String? = null, val services: List<String> = emptyList())

@Serializable data class Points(
    val minutesUnder60: Int = 1, val minutes60: Int = 2, val goal: Map<String, Int> = emptyMap(), val assist: Int = 3, val cleanSheet: Map<String, Int> = emptyMap(), val savesPerPoint: Int = 3,
    val penSaved: Int = 5, val penMissed: Int = -2, val concededPerMinus: Int = 2, val yellow: Int = -1, val red: Int = -3, val ownGoal: Int = -2,
)
@Serializable data class Rules(
    val budget: Double = 100.0, val squadSize: Int = 15, val maxPerClub: Int = 3, val squad: Map<String, Int> = mapOf("GK" to 2, "DEF" to 5, "MID" to 5, "FWD" to 3),
    val starting: Map<String, List<Int>> = mapOf("GK" to listOf(1, 1), "DEF" to listOf(3, 5), "MID" to listOf(2, 5), "FWD" to listOf(1, 3)),
    val transferCost: Int = 4, val maxFreeTransfers: Int = 5, val points: Points = Points(),
)
@Serializable data class Club(val id: Int, val name: String = "?", val short_name: String = "?", val color: String = "#999999", val color2: String = "#ffffff", val logo: String? = null, val rating: Int? = null)
@Serializable data class Player(
    val id: Int, val club_id: Int = 0, val name: String = "?", val position: String = "MID", val price: Double = 0.0, val status: String = "a", val news: String? = null,
    val total_points: Int = 0, val goals: Int = 0, val assists: Int = 0, val minutes: Int = 0, val bonus: Int = 0, val clean_sheets: Int = 0, val form: Double = 0.0, val selected_by: Double = 0.0,
) { val last get() = name.substringAfterLast(' '); val first get() = name.substringBeforeLast(' ', "") }
@Serializable data class Gameweek(val id: Int, val number: Int, val name: String = "", val deadline: String, val is_finished: Boolean = false, val avg: Double? = null, val highest: Int? = null, val teams: Int? = null)
@Serializable data class Boot(
    val rules: Rules = Rules(), val clubs: List<Club> = emptyList(), val players: List<Player> = emptyList(), val gameweeks: List<Gameweek> = emptyList(),
    val current: Int? = null, val next: Int? = null, val totalTeams: Int = 0, val seasonGameweeks: Int = 30, val seasonComplete: Boolean = false,
) {
    private val clubMap by lazy { clubs.associateBy { it.id } }
    private val playerMap by lazy { players.associateBy { it.id } }
    fun club(id: Int) = clubMap[id] ?: Club(id)
    fun player(id: Int) = playerMap[id]
    fun gw(n: Int?) = gameweeks.find { it.number == n }
    val nextGw get() = gw(next)
}

@Serializable data class Entry(
    val user_id: Int = 0, val team_name: String = "", val manager: String = "", val bank: Double = 0.0, val free_transfers: Int = 0, val first_gw: Int = 1, val total_points: Int = 0,
    val wildcard_used: Boolean = false, val bench_boost_used: Boolean = false, val triple_captain_used: Boolean = false, val overall_rank: Int = 0, val team_value: Double = 0.0, val unlimited_transfers: Boolean = false,
) { fun used(chip: String) = when (chip) { "wildcard" -> wildcard_used; "bench_boost" -> bench_boost_used; else -> triple_captain_used } }
@Serializable data class Owned(val player_id: Int, val purchase_price: Double = 0.0, val price: Double = 0.0, val selling_price: Double = 0.0)
@Serializable data class Pick(val player_id: Int, val slot: Int, val is_captain: Boolean = false, val is_vice: Boolean = false)
@Serializable data class NextGw(val number: Int, val deadline: String)
@Serializable data class TeamGw(val transfers_made: Int = 0, val transfer_cost: Int = 0, val chip: String? = null)
@Serializable data class ChipPlayed(val chip: String, val gw: Int = 0)
@Serializable data class MyTeam(val entry: Entry? = null, val squad: List<Owned> = emptyList(), val picks: List<Pick> = emptyList(), val next: NextGw? = null, val gw: TeamGw = TeamGw(), val chipHistory: List<ChipPlayed> = emptyList())
@Serializable data class Transfer(val gw: Int = 0, val out_name: String = "", val price_out: Double = 0.0, val in_name: String = "", val price_in: Double = 0.0, val created_at: String = "")

@Serializable data class HistoryRow(val number: Int, val name: String = "", val points: Int = 0, val bench_points: Int = 0, val rank: Int? = null, val transfers_made: Int = 0, val transfer_cost: Int = 0, val chip: String? = null, val total: Int = 0)
@Serializable data class EntryPage(val entry: Entry, val history: List<HistoryRow> = emptyList())
@Serializable data class PickPoints(
    val player_id: Int, val slot: Int = 0, val is_captain: Boolean = false, val is_vice: Boolean = false, val name: String = "", val position: String = "MID", val club: String = "",
    val minutes: Int = 0, val points: Int = 0, val multiplier: Int = 1, val autoSubIn: Boolean = false, val autoSubOut: Boolean = false,
)
@Serializable data class PointsPage(val picks: List<PickPoints> = emptyList(), val chip: String? = null, val points: Int = 0, val transferCost: Int = 0, val benchPoints: Int = 0, val transfersMade: Int = 0)

@Serializable data class MatchEvent(val type: String? = null, val detail: String? = null, val player: String? = null, val assist: String? = null, val min: Int = 0, val extra: Int? = null, val club: String = "home")
@Serializable data class Fixture(
    val id: Int, val gw: Int = 0, val home_club_id: Int, val away_club_id: Int, val kickoff: String, val venue: String? = null, val home_score: Int? = null, val away_score: Int? = null,
    val started: Boolean = false, val finished: Boolean = false, val status: String? = null, val elapsed: Int? = null, val finished_at: String? = null, val events: List<MatchEvent>? = null,
) {
    fun has(club: Int) = home_club_id == club || away_club_id == club
    fun other(club: Int) = if (home_club_id == club) away_club_id else home_club_id
    val played get() = home_score != null && away_score != null && (finished || started)
}
@Serializable data class Stat(
    val player_id: Int = 0, val fixture_id: Int = 0, val gw: Int = 0, val minutes: Int = 0, val goals: Int = 0, val assists: Int = 0, val goals_conceded: Int = 0, val saves: Int = 0, val pens_saved: Int = 0, val pens_missed: Int = 0,
    val yellow: Int = 0, val red: Int = 0, val own_goals: Int = 0, val bonus: Int = 0, val points: Int = 0, val name: String = "", val position: String = "MID", val club_id: Int = 0,
)
@Serializable data class FixturePage(val fixture: Fixture, val stats: List<Stat> = emptyList())
@Serializable data class PlayerPage(val player: Player, val history: List<Stat> = emptyList())

@Serializable data class Totals(
    val id: Int, val apps: Int = 0, val minutes: Int = 0, val goals: Int = 0, val assists: Int = 0, val clean_sheets: Int = 0, val goals_conceded: Int = 0, val saves: Int = 0, val pens_saved: Int = 0, val pens_missed: Int = 0,
    val yellow: Int = 0, val red: Int = 0, val own_goals: Int = 0, val bonus: Int = 0, val points: Int = 0,
)
@Serializable data class GwPlayer(val gw: Int, val id: Int, val points: Int = 0)
@Serializable data class Count(val gw: Int = 0, val id: Int = 0, val n: Int = 0, val chip: String = "")
@Serializable data class Moves(val `in`: List<Count> = emptyList(), val out: List<Count> = emptyList())
@Serializable data class Managers(val teams: Int = 0, val avg_total: Double? = null, val top_total: Double? = null, val avg_value: Double? = null)
@Serializable data class GwPoints(val gw: Int, val points: Int = 0)
@Serializable data class Winner(val gw: Int, val points: Int = 0, val user_id: Int = 0, val team_name: String = "", val manager: String = "")
@Serializable data class Stats(
    val players: List<Totals> = emptyList(), val gwPlayers: List<GwPlayer> = emptyList(), val captains: List<Count> = emptyList(), val chips: List<Count> = emptyList(), val transfers: List<Count> = emptyList(),
    val moves: Moves = Moves(), val managers: Managers = Managers(), val myHistory: List<GwPoints> = emptyList(), val gwWinners: List<Winner> = emptyList(),
)

@Serializable data class PriceChange(val gw: Int, val id: Int, val old_price: Double = 0.0, val new_price: Double = 0.0, val form: Double = 0.0, val created_at: String = "") { val by get() = Math.round((new_price - old_price) * 10) / 10.0 }
@Serializable data class News(val id: Int, val title: String = "", val body: String = "", val image_url: String? = null, val video_url: String? = null, val category: String = "", val created_at: String = "", val author: String? = null)

@Serializable data class League(val id: String, val name: String = "", val code: String? = null, val owner_id: Int? = null, val start_gw: Int = 1, val members: Int = 0, val my_rank: Int? = null)
@Serializable data class Standing(val user_id: Int, val team_name: String = "", val manager: String = "", val total: Int = 0, val gw_points: Int = 0, val rank: Int = 0)
@Serializable data class LeaguePage(val league: League, val standings: List<Standing> = emptyList())
@Serializable data class InviteTop(val team_name: String = "", val manager: String = "", val total_points: Int = 0)
@Serializable data class Invite(val id: String, val name: String = "", val code: String = "", val start_gw: Int = 1, val owner: String? = null, val members: Int = 0, val top: List<InviteTop> = emptyList(), val member: Boolean = false, val hasTeam: Boolean = false)

/* ---------- Finished seasons ---------- */

@Serializable data class AwardPlayer(val name: String = "", val club: String? = null, val short_name: String? = null, val position: String = "MID", val goals: Int = 0, val assists: Int = 0, val cs: Int = 0, val pts: Int = 0, val n: Int = 0, val rise: Double? = null, val start_price: Double = 0.0, val price: Double = 0.0) { val at get() = club ?: short_name ?: "" }
@Serializable data class AwardClub(val name: String = "", val pts: Int = 0, val w: Int = 0, val d: Int = 0, val l: Int = 0, val gf: Int = 0)
@Serializable data class AwardManager(val team_name: String = "", val manager: String = "", val total_points: Int = 0)
@Serializable data class Awards(
    val champions: AwardClub? = null, val relegated: List<AwardClub> = emptyList(), val table: List<AwardClub>? = null, val goldenBoot: List<AwardPlayer> = emptyList(), val playmaker: List<AwardPlayer> = emptyList(), val goldenGlove: List<AwardPlayer> = emptyList(),
    val playerOfSeason: List<AwardPlayer> = emptyList(), val teamOfSeason: List<AwardPlayer> = emptyList(), val managers: List<AwardManager> = emptyList(), val totalGoals: Int = 0, val matches: Int = 0, val teamCount: Int = 0,
    val mostCaptained: AwardPlayer? = null, val mostTransferredIn: AwardPlayer? = null, val biggestRiser: AwardPlayer? = null,
)
@Serializable data class GwBest(val number: Int = 0, val points: Int = 0)
@Serializable data class BestCaptain(val name: String = "", val gw: Int = 0, val pts: Int = 0)
@Serializable data class WrappedChip(val chip: String = "", val gw: Int = 0, val points: Int = 0)
@Serializable data class WrappedLeague(val name: String = "", val rank: Int = 0, val size: Int = 0)
@Serializable data class WrappedMe(
    val team: String = "", val manager: String = "", val total: Int = 0, val gameweeks: Int = 0, val average: Double = 0.0, val rank: Int = 1, val teams: Int = 1, val gwWins: Int = 0, val history: List<GwPoints> = emptyList(), val best: GwBest? = null, val worst: GwBest? = null,
    val mvp: List<AwardPlayer> = emptyList(), val captainPoints: Int = 0, val bestCaptain: BestCaptain? = null, val transfers: Int = 0, val hits: Int = 0, val chips: List<WrappedChip> = emptyList(), val bench: Int = 0, val leagues: List<WrappedLeague> = emptyList(),
)
@Serializable data class Wrapped(val awards: Awards = Awards(), val me: WrappedMe? = null)
@Serializable data class SeasonGw(val gw: Int, val points: Int = 0, val rank: Int? = null, val chip: String? = null)
@Serializable data class SeasonMine(val points: Int = 0, val rank: Int = 0, val team_name: String = "", val best_points: Int? = null, val best_gw: Int? = null, val history: List<SeasonGw>? = null)
@Serializable data class SeasonTop(val rank: Int = 0, val user_id: Int? = null, val team_name: String = "", val manager: String = "", val points: Int = 0)
@Serializable data class Season(val id: String, val name: String = "", val started_at: String? = null, val closed_at: String? = null, val summary: Awards? = null, val managers: Int = 0, val mine: SeasonMine? = null, val top: List<SeasonTop> = emptyList())
