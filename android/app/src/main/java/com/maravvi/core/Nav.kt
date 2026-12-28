package com.maravvi.core

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.toMutableStateList

/** The pages the person has opened, newest last. Addresses look like the website's: "match/36". */
class Nav(start: List<String>) {
    val stack = start.toMutableStateList()
    val now get() = stack.last()
    fun go(to: String) { if (stack.last() != to) stack.add(to); if (stack.size > 40) stack.removeAt(1) }
    /** Change the page without adding a step to go back to. */
    fun swap(to: String) { stack[stack.lastIndex] = to }
    /** Open one of the bottom tabs. */
    fun tab(to: String) { stack.clear(); stack.add(HOME); if (to != HOME) stack.add(to) }
    fun back(): Boolean { if (stack.size < 2) return false; stack.removeAt(stack.lastIndex); return true }
    companion object {
        const val HOME = ""
        val saver = Saver<Nav, ArrayList<String>>({ ArrayList(it.stack) }, { Nav(it) })
    }
}

val LocalNav = staticCompositionLocalOf<Nav> { error("no nav") }
val nav: Nav @Composable get() = LocalNav.current

@Composable
fun rememberNav(first: String) = rememberSaveable(saver = Nav.saver) { Nav(if (first == Nav.HOME) listOf(Nav.HOME) else listOf(Nav.HOME, first)) }

/** Shows the newest page; each page keeps its place on the screen while others are open on top of it. */
@Composable
fun Pages(n: Nav, page: @Composable (List<String>) -> Unit) {
    val holder = rememberSaveableStateHolder()
    BackHandler(n.stack.size > 1) { n.back() }
    val id = "${n.stack.size}:${n.now}"
    key(id) { holder.SaveableStateProvider(id) { page(n.now.split('/')) } }
}
