package com.example.tictactoe

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.util.Arrays

// --- Player Tests ---
class PlayerTest {
    @Test
    fun testPlayerOpponent() {
        // X's opponent should be O
        assertEquals(Player.O, Player.X.opponent)
        // O's opponent should be X
        assertEquals(Player.X, Player.O.opponent)
    }
}

// --- Position Tests ---
class PositionTest {
    @Test
    fun testValidPosition() {
        // Test valid index 0
        val pos0 = Position(0)
        assertEquals(0, pos0.index)
        // Test valid index 8
        val pos8 = Position(8)
        assertEquals(8, pos8.index)
    }

    @Test(expected = IllegalArgumentException::class)
    fun testInvalidPositionTooHigh() {
        // Test index 9
        Position(9)
    }

    @Test(expected = IllegalArgumentException::class)
    fun testInvalidPositionTooLow() {
        // Test index -1
        Position(-1)
    }
}

// --- Board Tests ---
class BoardTest {
    private lateinit var fullBoard: Board
    private lateinit var emptyBoard: Board

    @Before
    fun setUp() {
        // Setup an empty board
        emptyBoard = Board()

        // Setup a full board for testing winner/isFull
        val cells = listOf(Player.X, Player.O, Player.X, Player.O, Player.X, Player.O, Player.X, Player.O, Player.X)
        fullBoard = Board(cells)
    }

    @Test
    fun testBoardInitialization() {
        // Test default constructor creates a board of size 9 with nulls
        assertEquals(9, emptyBoard.cells.size)
        assertTrue(emptyBoard.cells.all { it == null })
    }

    @Test(expected = IllegalArgumentException::class)
    fun testBoardInvalidSize() {
        // Test constructor with incorrect size
        Board(listOf(Player.X))
    }

    @Test
    fun testGetCell() {
        // Test getting a cell from an empty board
        val pos = Position(4)
        assertNull(emptyBoard.get(pos))

        // Test getting a cell from a populated board (using fullBoard setup)
        val posX = Position(0)
        assertEquals(Player.X, fullBoard.get(posX))
    }

    @Test
    fun testPlaceOnEmptyCell() {
        // Test placing a player on an empty cell, resulting in a new board
        val pos = Position(4)
        val newBoard = emptyBoard.place(pos, Player.X)

        // Check the new board state
        assertNotNull(newBoard.get(pos))
        assertEquals(Player.X, newBoard.get(pos))
        // Check the original board is unchanged (immutability)
        assertNull(emptyBoard.get(pos))
    }

    @Test(expected = IllegalStateException::class)
    fun testPlaceOnOccupiedCell() {
        // Test placing a player on an already occupied cell
        val pos = Position(4)
        val occupiedBoard = emptyBoard.place(pos, Player.X)
        
        // Attempt to place another player on the same cell
        occupiedBoard.place(pos, Player.O)
    }

    @Test
    fun testEmptyPositions() {
        // Test emptyPositions on an empty board
        val emptyPositions = emptyBoard.emptyPositions()
        assertEquals(9, emptyPositions.size)
        // Check they are in ascending index order
        for (i in 0 until 9) {
            assertEquals(Position(i), emptyPositions[i])
        }

        // Test emptyPositions on a full board
        val fullPositions = fullBoard.emptyPositions()
        assertTrue(fullPositions.isEmpty())
    }

    @Test
    fun testIsFull() {
        // Test isFull on an empty board
        assertFalse(emptyBoard.isFull())

        // Test isFull on a full board
        assertTrue(fullBoard.isFull())
    }

    @Test
    fun testWinner() {
        // Test winner on an empty board
        assertNull(emptyBoard.winner())

        // Test winner on a board with no winning line (e.g., fullBoard setup above, which is X-O-X...)
        // We need a specific test case for no winner when full.
        val noWinnerBoard = Board(listOf(Player.X, Player.O, Player.X, Player.O, Player.X, Player.O, Player.O, Player.X, Player.O))
        assertNull(noWinnerBoard.winner())

        // Test winner for a row win (0, 1, 2)
        val rowWinBoard = Board(listOf(Player.X, Player.X, Player.X, Player.O, Player.O, null, null, null, null))
        assertEquals(Player.X, rowWinBoard.winner())

        // Test winner for a column win (0, 3, 6)
        val colWinBoard = Board(listOf(Player.X, null, null, Player.X, null, null, Player.X, null, null))
        assertEquals(Player.X, colWinBoard.winner())

        // Test winner for a diagonal win (0, 4, 8)
        val diagWinBoard = Board(listOf(Player.X, null, null, null, Player.X, null, null, null, Player.X))
        assertEquals(Player.X, diagWinBoard.winner())
    }
}

