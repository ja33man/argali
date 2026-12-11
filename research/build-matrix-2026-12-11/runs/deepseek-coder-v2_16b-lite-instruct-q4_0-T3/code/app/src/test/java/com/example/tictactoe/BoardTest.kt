package com.example.tictactoe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class BoardTest {

    @Test
    fun defaultBoardIsEmptyAndHasNineCells() {
        val b = Board()
        assertEquals(9, b.cells.size)
        assertTrue(b.emptyPositions().size == 9)
        assertNull(b[Position(0)])
        assertFalse(b.isFull())
        assertNull(b.winner())
    }

    @Test
    fun boardRequiresExactlyNineCells() {
        assertThrows(IllegalArgumentException::class.java) { Board(cells = listOf(Player.X, Player.O)) }
        assertThrows(IllegalArgumentException::class.java) { Board(cells = List(10) { null }) }
        assertThrows(IllegalArgumentException::class.java) { Board(cells = List(8) { null }) }
    }

    @Test
    fun equalsAndHashCodeCompareCells() {
        val a = Board(cells = listOf(Player.X, null, null, Player.O, null, null, null, null, Player.O))
        val b = Board(cells = listOf(Player.X, null, null, Player.O, null, null, null, null, Player.O))
        val c = Board(cells = listOf(Player.O, null, null, Player.O, null, null, null, null, Player.O))
        assertEquals(b, a)
        assertEquals(a.hashCode(), b.hashCode())
        assertNotEquals(a, c)
    }

    @Test
    fun getReturnsCellPlayerOrNullWhenEmpty() {
        val b = Board(cells = listOf(null, Player.O, null, null, null, Player.X, null, null, null))
        assertNull(b[Position(0)])
        assertEquals(Player.O, b[Position(1)])
        assertEquals(Player.X, b[Position(5)])
    }

    @Test
    fun placeReturnsNewBoardAndLeavesReceiverUnchanged() {
        // placing X at cell 0 mutates the new board but not the receiver, and equal inputs give equal boards
        val a = Board()
        val b = a.place(Position(0), Player.X)
        assertEquals(Player.X, b[Position(0)])
        assertNull(a[Position(0)])
        assertEquals(b, a.place(Position(0), Player.X))
    }

    @Test
    fun placeThrowsIllegalStateExceptionOnAnOccupiedCell() {
        // cell 0 is occupied by X, so placing O there must throw per the contract
        val b = Board().place(Position(0), Player.X)
        assertThrows(IllegalStateException::class.java) { b.place(Position(0), Player.O) }
    }

    @Test
    fun emptyPositionsReturnsAscendingEmptyCells() {
        // cells 1 (O) and 5 (X) are occupied, so only the remaining indices stay empty in ascending order
        val b = Board(cells = listOf(null, Player.O, null, null, null, Player.X, null, null, null))
        assertEquals(listOf(Position(0), Position(2), Position(3), Position(4), Position(6), Position(7), Position(8)), b.emptyPositions())
    }

    @Test
    fun emptyPositionsReturnsNoCellsOnAFullBoard() {
        val b = Board(cells = listOf(Player.X, Player.O, Player.O, Player.X, Player.X, Player.O, Player.X, Player.O, Player.O))
        assertEquals(emptyList<Position>(), b.emptyPositions())
    }

    @Test
    fun isFullIsFalseWhenThereIsAnEmptyCell() {
        assertFalse(Board().isFull())
        assertFalse(Board(cells = listOf(null, null, null, null, null, null, null, null, null)).isFull())
        // one X and eight nulls -> not full
        assertFalse(Board(cells = listOf(null, null, null, null, null, null, null, null, Player.X)).isFull())
    }

    @Test
    fun isFullIsTrueWhenAllNineCellsAreOccupied() {
        val b = Board(cells = List(9) { Player.X })
        assertTrue(b.isFull())
    }

    @Test
    fun winnerReturnsThePlayerWhoOwnsAFullLine() {
        // row 0 all X -> X wins; column 1 all O -> O wins; diagonal 0-4-8 all O -> O wins
        val xRow = Board(cells = listOf(Player.X, Player.X, Player.X, null, null, null, null, null, null))
        val oCol = Board(cells = listOf(null, Player.O, null, null, Player.O, null, Player.O, Player.O, null))
        val diag = Board(cells = listOf(Player.O, null, Player.O, null, Player.O, null, null, null, Player.O))
        assertEquals(Player.X, xRow.winner())
        assertEquals(Player.O, oCol.winner())
        assertEquals(Player.O, diag.winner())
    }

    @Test
    fun winnerReturnsThePlayerWhoOwnsADiagonal() {
        // diagonal 0-4-8 all O -> O wins
        val b = Board(cells = listOf(Player.O, null, null, null, Player.O, null, null, null, Player.O))
        assertEquals(Player.O, b.winner())
    }

    @Test
    fun winnerReturnsThePlayerWhoOwnsTheOnlyFullLine() {
        // only row 0 (X,X,X) is a complete line, so X is the winner
        val b = Board(cells = listOf(Player.X, Player.X, Player.X, Player.O, Player.O, Player.X, null, null, Player.O))
        assertEquals(Player.X, b.winner())
    }

    @Test
    fun winnerReturnsNullWhenNoLineIsComplete() {
        // no row, column or diagonal is all one player:
        // row 0 = X,O,O; row 1 = O,X,X; row 2 = X,O,O; col 0 = X,O,X; col 1 = O,X,O; col 2 = O,X,O
        val b = Board(cells = listOf(Player.X, Player.O, Player.O, Player.O, Player.X, Player.X, Player.X, Player.O, Player.O))
        assertNull(b.winner())
    }
}
