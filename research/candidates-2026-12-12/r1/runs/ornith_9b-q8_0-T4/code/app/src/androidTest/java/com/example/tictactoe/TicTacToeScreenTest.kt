package com.example.tictactoe

import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Hidden acceptance test of the benchmark, run on a freshly wiped emulator
 * after the model finished. It checks the ui contract through MainActivity:
 * cells cell_0..cell_8, status, restart, and the CPU answering as O.
 */
@RunWith(AndroidJUnit4::class)
class TicTacToeScreenTest {
    @get:Rule
    val rule = createAndroidComposeRule<MainActivity>()

    /** Text of a tagged node and everything inside it (the tag may sit on a Box around the Text). */
    private fun textOf(tag: String): String {
        fun collect(node: SemanticsNode): String =
            (node.config.getOrNull(SemanticsProperties.Text)?.joinToString("") { it.text } ?: "") +
                node.children.joinToString("") { collect(it) }
        return collect(rule.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode())
    }

    private fun cells() = (0..8).map { textOf("cell_$it") }

    @Test
    fun startsEmptyWithYourTurn() {
        assertEquals(List(9) { "" }, cells())
        assertEquals("Your turn", textOf("status"))
    }

    @Test
    fun cpuAnswersCornerWithCenter() {
        rule.onNodeWithTag("cell_0").performClick()
        rule.waitForIdle()
        assertEquals("X", textOf("cell_0"))
        assertEquals("O", textOf("cell_4"))
        assertEquals(1, cells().count { it == "O" })
    }

    @Test
    fun tappingAnOccupiedCellChangesNothing() {
        rule.onNodeWithTag("cell_0").performClick()
        rule.waitForIdle()
        val before = cells()
        rule.onNodeWithTag("cell_4").performClick()
        rule.waitForIdle()
        assertEquals(before, cells())
    }

    @Test
    fun restartClearsTheBoard() {
        rule.onNodeWithTag("cell_0").performClick()
        rule.waitForIdle()
        rule.onNodeWithTag("restart").performClick()
        rule.waitForIdle()
        assertEquals(List(9) { "" }, cells())
        assertEquals("Your turn", textOf("status"))
    }

    @Test
    fun aWholeGameEndsWithoutAHumanWin() {
        // Keep tapping the first empty cell until the game is over.
        repeat(5) {
            if (textOf("status") != "Your turn") return@repeat
            val empty = cells().indexOfFirst { it.isEmpty() }
            if (empty >= 0) rule.onNodeWithTag("cell_$empty").performClick()
            rule.waitForIdle()
        }
        val status = textOf("status")
        assertTrue("status was '$status'", status == "O wins" || status == "Draw")
    }
}
