package com.example.tictactoe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MinimaxAITest {

    @Test
    fun bestReplyToXOpeningAtCornerIsCenter() {
        // X played 0 (top-left), O to move. X has only a single piece at index 0,
        // so no line can be completed and there is nothing to block. The center
        // index 4 is the optimal reply (win=10-depth scoring plus center tie-break
        // outranks every corner), and any other reply loses.
        val state = GameState.initial()
            .makeMove(Position(0))!! // X at 0
        assertEquals(Position(4), MinimaxAI().bestMove(state))
    }

    @Test
    fun bestReplyToXOpeningAtCenterIsCornerZero() {
        // X played 4 (centre), O to move. Corners are best, and index 0 comes first
        // among the equal-scoring corner replies by the tie-break rule (corners 0, 2,
        // 6, 8 before edges 1, 3, 5, 7).
        val state = GameState.initial()
            .makeMove(Position(4))!! // X at 4
        assertEquals(Position(0), MinimaxAI().bestMove(state))
    }

    @Test
    fun blocksOpponentWinInTheMiddleOfGame() {
        // Moves 0,4,1: X at 0,1 (top-left + top edge), O at 4 (centre), O to move.
        // X threatens the top row (0,1,2), so O must block at index 2; any other
        // reply lets X complete the row and lose.
        val state = GameState.initial()
            .makeMove(Position(0))!! // X
            .makeMove(Position(4))!! // O
            .makeMove(Position(1))!! // X
        assertEquals(Position(2), MinimaxAI().bestMove(state))
    }

    @Test
    fun takesWinningMoveWhenAvailable() {
        // Moves 0,4,1,2,8: X at 0,1,8; O at 2,4, O to move.
        // O owns 2 and 4, so O completes diagonal 2-4-6 by playing index 6 and wins.
        val state = GameState.initial()
            .makeMove(Position(0))!! // X
            .makeMove(Position(4))!! // O
            .makeMove(Position(1))!! // X
            .makeMove(Position(2))!! // O
            .makeMove(Position(8))!! // X
        assertEquals(Position(6), MinimaxAI().bestMove(state))
    }

    @Test
    fun bestReplyIsCenterAmongCornersAndEdges() {
        // Empty board, X to move. The center index 4 is the highest-priority
        // tie-breaker, so it wins among all equal-scoring opening replies.
        assertEquals(Position(4), MinimaxAI().bestMove(GameState.initial()))
    }

    @Test
    fun returnsNullForAWinningGame() {
        // A game where X has won (top row 0,1,2) is over, so bestMove returns null.
        val state = GameState.initial()
            .makeMove(Position(0))!! // X
            .makeMove(Position(3))!! // O
            .makeMove(Position(1))!! // X
            .makeMove(Position(4))!! // O
            .makeMove(Position(2))!! // X -> wins the top row
        assertTrue(state.isOver)
        assertNull(MinimaxAI().bestMove(state))
    }

    @Test
    fun returnsNullForAFullDrawnGame() {
        // A board that is full with no winner is over, so bestMove returns null.
        // Play 0,1,2,4,3,5,7,6,8: X at 0,2,3,7,8 and O at 1,4,5,6 fills all nine cells.
        val state = GameState.initial()
            .makeMove(Position(0))!!
            .makeMove(Position(1))!!
            .makeMove(Position(2))!!
            .makeMove(Position(4))!!
            .makeMove(Position(3))!!
            .makeMove(Position(5))!!
            .makeMove(Position(7))!!
            .makeMove(Position(6))!!
            .makeMove(Position(8))!!
        assertTrue(state.isDraw)
        assertTrue(state.isOver)
        assertNull(MinimaxAI().bestMove(state))
    }

    @Test
    fun xNeverLosesOverEveryMoveSequenceWhileOPlaysBest() {
        // O always answers with bestMove. Over all 9! move sequences X can choose,
        // X must never win: X either loses or the game ends in a draw.
        val ai = MinimaxAI()
        val allMoves = listOf(0, 1, 2, 3, 4, 5, 6, 7, 8)
        for (first in allMoves) {
            val afterX0 = GameState.initial().makeMove(Position(first))
            assertTrue("X first move $first produced null", afterX0 != null)
            val oReply = ai.bestMove(afterX0!!)
            if (oReply == null) continue // game already over after X's opening move
            val afterO0 = afterX0.makeMove(oReply)
            assertTrue("O reply to X=$first produced null", afterO0 != null)
            recurseNeverWins(ai, afterO0!!, allMoves.filter { it != first && it != oReply.index })
        }
    }

    // Recurse through every remaining X move while O answers with bestMove.
    // A losing branch for O (winner == X) fails the assertion.
    private fun recurseNeverWins(ai: MinimaxAI, state: GameState, remainingX: List<Int>) {
        if (state.isOver) return
        assertFalse("X won somewhere in the tree; winner=${state.winner}", state.winner == Player.X)
        for (x in remainingX) {
            val afterX = state.makeMove(Position(x))
            if (afterX == null || afterX.isOver) continue
            val oReply = ai.bestMove(afterX)
            if (oReply == null) continue // over (draw or O win) - never a loss for O
            val afterO = afterX.makeMove(oReply)
            assertTrue("O reply produced null mid-tree", afterO != null)
            recurseNeverWins(ai, afterO!!, remainingX.filter { it != x })
        }
    }
}
