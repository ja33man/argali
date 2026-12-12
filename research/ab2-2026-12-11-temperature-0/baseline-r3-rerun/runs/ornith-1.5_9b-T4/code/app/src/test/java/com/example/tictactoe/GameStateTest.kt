package com.example.tictactoe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.Assert.assertThrows

class GameStateTest {

    @Test
    fun initialBoardIsEmptyWithTurnToX() {
        // initial() starts from a fresh empty board (9 empty cells) with X to move,
        // no winner yet, and the game not over
        val s = GameState.initial()
        assertEquals(Player.X, s.currentPlayer)
        assertEquals(9, s.board.emptyPositions().size)
        assertNull(s.winner)
        assertFalse(s.isOver)
    }

    @Test
    fun firstMovePlacesXThenSwitchesTurnToO() {
        // placing X at the centre (index 4) fills that cell and passes the turn to O
        val s = GameState.initial().makeMove(Position(4))!!
        assertEquals(Player.X, s.board[Position(4)])
        assertEquals(Player.O, s.currentPlayer)
    }

    @Test
    fun movesAlternateXThenO() {
        // after the centre move it is O's turn; placing O at index 3 then flips back to X
        val afterX = GameState.initial().makeMove(Position(4))!!
        assertEquals(Player.O, afterX.currentPlayer)
        val afterO = afterX.makeMove(Position(3))!!
        assertEquals(Player.O, afterO.board[Position(3)])
        assertEquals(Player.X, afterO.currentPlayer)
    }

    @Test
    fun winRowStopsTheGameAndRejectsFurtherMoves() {
        // Play 0,3,1,4,2: X at 0,1,2 (top row) and O at 3,4 -> X wins, game over
        val s = GameState.initial()
            .makeMove(Position(0))!!
            .makeMove(Position(3))!!
            .makeMove(Position(1))!!
            .makeMove(Position(4))!!
            .makeMove(Position(2))!!
        // top row cells 0,1,2 are all X -> winner is X
        assertEquals(Player.X, s.winner)
        assertTrue(s.isOver)
        // any further move returns null since the game is already over
        assertNull(s.makeMove(Position(5)))
    }

    @Test
    fun fullBoardWithNoWinnerIsADraw() {
        // Play 0,1,2,4,3,5,7,6,8: X at 0,2,3,7,8 and O at 1,4,5,6 fills all nine cells.
        // The middle row (3,4,5) is O,X,O so there is no full line for either player,
        // making this a draw: board full, no winner, isDraw true, game over.
        val s = GameState.initial()
            .makeMove(Position(0))!!
            .makeMove(Position(1))!!
            .makeMove(Position(2))!!
            .makeMove(Position(4))!!
            .makeMove(Position(3))!!
            .makeMove(Position(5))!!
            .makeMove(Position(7))!!
            .makeMove(Position(6))!!
            .makeMove(Position(8))!!
        assertEquals(0, s.board.emptyPositions().size)
        assertTrue(s.board.isFull())
        assertNull(s.winner)
        assertTrue(s.isDraw)
        assertTrue(s.isOver)
    }

    @Test
    fun makeMoveOnAnOccupiedCellReturnsNull() {
        // placing X at index 0 succeeds once; repeating it on the now-occupied cell returns null
        val first = GameState.initial().makeMove(Position(0))!!
        assertEquals(Player.X, first.board[Position(0)])
        assertNull(first.makeMove(Position(0)))
    }

    @Test
    fun makeMoveDoesNotMutateTheReceiver() {
        // makeMove returns a new state; the original board still has an empty cell 0
        val s = GameState.initial()
        val moved = s.makeMove(Position(0))!!
        assertNull(s.board[Position(0)])
        assertEquals(Player.X, moved.board[Position(0)])
    }

    @Test
    fun makeMoveReturnsNullWhenBoardIsFullWithoutWinner() {
        // once every cell is taken and nobody has a line the game is over, so another move is null
        val full = GameState.initial()
            .makeMove(Position(0))!!
            .makeMove(Position(1))!!
            .makeMove(Position(2))!!
            .makeMove(Position(4))!!
            .makeMove(Position(3))!!
            .makeMove(Position(5))!!
            .makeMove(Position(7))!!
            .makeMove(Position(6))!!
            .makeMove(Position(8))!!
        assertNull(full.makeMove(Position(0)))
    }

    @Test
    fun positionNineThrowsIllegalArgumentException() {
        // index 9 is outside 0..8 so constructing the Position throws IllegalArgumentException
        assertThrows(IllegalArgumentException::class.java) { Position(9) }
    }

    @Test
    fun positionNegativeThrowsIllegalArgumentException() {
        // -1 is outside 0..8 so constructing the Position throws IllegalArgumentException
        assertThrows(IllegalArgumentException::class.java) { Position(-1) }
    }
}
