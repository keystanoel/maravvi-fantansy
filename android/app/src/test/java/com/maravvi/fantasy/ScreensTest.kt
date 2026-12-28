package com.maravvi.fantasy

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.maravvi.core.Net
import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Draws pages with data from a running server and saves pictures of them. Skipped unless a folder is given:
 * build with -Pserver=http://localhost:3002, and set the system properties shots (folder), routes ("table,stats>Clubs") and, to sign in, user ("email:password").
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = FantasyApp::class)
class ScreensTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @Test fun draw() {
        val out = System.getProperty("shots").orEmpty(); assumeTrue(out.isNotEmpty())
        RuntimeEnvironment.setQualifiers("w393dp-h${System.getProperty("tall")}dp-${if (System.getProperty("night").isNullOrEmpty()) "notnight" else "night"}-xhdpi")
        System.getProperty("user").orEmpty().split(':').takeIf { it.size == 2 }?.let { (email, password) ->
            runBlocking { Net.post("/auth/login", json("email" to email, "password" to password)); Session.check() }
        }
        var page by mutableStateOf("")
        rule.setContent { androidx.compose.runtime.key(page) { FantasyRoot(page) } }
        System.getProperty("routes")!!.split(',').forEach { r ->
            val steps = r.split('>'); page = "zz"; rule.waitForIdle(); page = steps[0]
            settle(); steps.drop(1).forEach { val n = rule.onAllNodesWithText(it).onLast(); runCatching { n.performScrollTo() }; n.performClick(); settle() }
            File(out, r.replace(Regex("[^A-Za-z0-9]+"), "_").trim('_').ifEmpty { "home" } + ".png").outputStream().use { picture().compress(Bitmap.CompressFormat.PNG, 90, it) }
        }
    }
    /** Every open window, one on top of the other, so sheets and dialogs show too. */
    private fun picture(): Bitmap = rule.runOnIdle {
        val main = rule.activity.window.decorView
        Bitmap.createBitmap(main.width, main.height, Bitmap.Config.ARGB_8888).also { b ->
            val c = Canvas(b); WindowInspector.getGlobalWindowViews().forEach { v -> val at = IntArray(2); v.getLocationOnScreen(at); c.save(); c.translate(at[0].toFloat(), at[1].toFloat()); v.draw(c); c.restore() }
        }
    }

    private fun settle() = repeat(14) { Thread.sleep(60); rule.waitForIdle(); rule.mainClock.advanceTimeBy(100) }
}
