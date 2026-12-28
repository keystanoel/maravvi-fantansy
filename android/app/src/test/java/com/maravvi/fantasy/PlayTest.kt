package com.maravvi.fantasy

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import com.maravvi.core.Net
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Plays the game through the screens against a test server: new account, squad, line-up, transfer, chip, league, log out.
 * Skipped unless the system property user is "new". Build with -Pserver=http://localhost:3002. Never point it at the live server.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = FantasyApp::class, qualifiers = "w393dp-h1500dp-xhdpi")
class PlayTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun settle() = repeat(12) { Thread.sleep(60); rule.waitForIdle(); rule.mainClock.advanceTimeBy(100) }
    private fun tap(m: SemanticsMatcher) { val n = rule.onAllNodes(m).onLast(); runCatching { n.performScrollTo() }; n.performClick(); settle() }
    private fun tap(text: String) = tap(hasText(text) and hasClickAction() or hasText(text))
    private fun type(label: String, text: String) { rule.onNode(hasText(label) and hasSetTextAction()).performTextInput(text); settle() }
    private fun sees(text: String) = assertTrue("“$text” is on the screen, which shows: " + shown(), rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty())
    private fun shown() = rule.onAllNodes(SemanticsMatcher("text") { true }).fetchSemanticsNodes().flatMap { n -> n.config.filter { it.key.name == "Text" || it.key.name == "EditableText" }.map { it.value.toString() } }.joinToString(" | ").take(900)
    private fun team() = runBlocking { Net.fetch<MyTeam>("/my-team", false) }

    @Test fun play() {
        assumeTrue(System.getProperty("user") == "new"); assertTrue(Net.base.contains("localhost"))
        rule.setContent { FantasyRoot("register") }; settle()
        val id = System.currentTimeMillis()
        type("Full name", "Play Tester"); type("Email", "play$id@test.local"); type("Password, at least 8 characters", "password1")
        rule.onAllNodes(hasText("Create account") and hasClickAction()).onLast().performClick(); settle(); settle()
        assertNotNull(Session.me); tap("Pick your squad"); settle(); sees("Budget left")

        tap("Auto pick"); sees("15/15"); tap("Enter squad"); type("Team name", "Play $id")
        rule.onAllNodes(hasText("Enter squad") and hasClickAction()).onLast().performClick(); settle(); settle()
        val t = team(); assertEquals(15, t.squad.size); assertEquals(15, t.picks.size); sees("Team saved")

        // Captain and a swap from the bench
        val b = runBlocking { Net.fetch<Boot>("/bootstrap", false) }; val order = t.picks.sortedBy { it.slot }.map { it.player_id }
        fun spot(p: Int) = hasContentDescription(b.player(p)!!.name, substring = true) and hasClickAction()
        val captain = order.take(11).last { id2 -> t.picks.none { it.player_id == id2 && (it.is_captain || it.is_vice) } }
        tap(spot(captain)); tap("Make captain")
        val out = order.take(11).first { x -> x != captain && order.drop(11).any { b.canSwap(order, x, it) } }; val into = order.drop(11).first { b.canSwap(order, out, it) }
        tap(spot(out)); tap("Substitute"); tap(spot(into)); tap("Save your team")
        val t2 = team(); assertEquals(captain, t2.picks.single { it.is_captain }.player_id); assertTrue(t2.picks.single { it.player_id == into }.slot <= 11); assertTrue(t2.picks.single { it.player_id == out }.slot > 11)

        // Bench Boost on and off again
        tap("Bench Boost"); tap("Play Bench Boost"); assertEquals("bench_boost", team().gw.chip); tap("Bench Boost"); assertNull(team().gw.chip)

        // A transfer
        rule.onNode(hasText("Fantasy") and hasClickAction()).performClick(); settle(); tap("Transfers")
        tap(spot(out)); tap("Remove"); tap("Add player")
        rule.onAllNodes(hasContentDescription("Add ", substring = true).not() and hasText("+") and hasClickAction() or SemanticsMatcher("add") { n -> n.config.any { it.key.name == "OnClick" && (it.value as? androidx.compose.ui.semantics.AccessibilityAction<*>)?.label?.startsWith("Add ") == true } }).onFirst().performClick(); settle(); settle()
        tap("Next"); tap("Confirm"); settle()
        assertTrue(team().squad.map { it.player_id }.toSet() != t.squad.map { it.player_id }.toSet())

        // A league
        rule.onNode(hasText("Fantasy") and hasClickAction()).performClick(); settle(); tap("Create or join a league"); type("League name", "Friends $id"); tap("Create league"); sees("League created"); tap("Open league"); sees("Friends $id"); sees("Play $id")
        tap("Delete"); rule.onAllNodes(hasText("Delete") and hasClickAction()).onLast().performClick(); settle()
        assertTrue(runBlocking { Net.fetch<List<League>>("/leagues", false) }.isEmpty())

        rule.onNode(hasText("Fantasy") and hasClickAction()).performClick(); settle(); tap("Log out"); assertNull(Session.me)
        rule.onNode(hasText("Fantasy") and hasClickAction()).performClick(); settle(); sees("Welcome back")
        type("Email", "play$id@test.local"); type("Password", "wrong-pass"); rule.onAllNodes(hasText("Log in") and hasClickAction()).onLast().performClick(); settle(); sees("Wrong email or password.")
    }
}
