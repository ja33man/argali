package com.example.tictactoe

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

// Assuming Player, Position, Board, and GameState are defined in the same package
// and adhere strictly to the contract provided.

class GameStateTest {

    private lateinit var initialGameState: GameState

    @Before
    fun setUp() {
        // Setup for tests that start from the initial state
        initialGameState = GameState.initial()
    }

    // --- Player Tests ---
    @Test
    fun testPlayerOpponent() {
        assertEquals(Player.O, Player.X.opponent)
        assertEquals(Player.X, Player.O.opponent)
    }

    // --- Position Tests ---
    @Test
    fun testPositionValidIndex() {
        // Test valid indices
        val pos0 = Position(0)
        val pos8 = Position(8)
        // If Position constructor validates, these should succeed without exception
        assertNotNull(pos0)
        assertNotNull(pos8)
    }

    @Test
    fun testPositionInvalidIndexThrowsException() {
        // Test index out of range (9)
        try {
            Position(9)
            fail("Expected IllegalArgumentException for index 9")
        } catch (e: IllegalArgumentException) {
            // Expected
        }

        // Test index out of range (-1)
        try {
            Position(-1)
            fail("Expected IllegalArgumentException for index -1")
        } catch (e: IllegalArgumentException) {
            // Expected
        }
    }

    // --- Board Tests ---
    @Test
    fun testBoardInitialization() {
        // Test default initialization (should be 9 null cells)
        val board = Board()
        assertEquals(9, board.cells.size)
        assertTrue(board.cells.all { it == null })
        assertFalse(board.isFull())
    }

    @Test
    fun testBoardInitializationWithData() {
        // Test initialization with some data
        val cells = listOf(Player.X, null, Player.O, null, null, null, null, null, null)
        val board = Board(cells)
        assertEquals(Player.X, board.get(Position(0)))
        assertNull(board.get(Position(1)))
        assertEquals(Player.O, board.get(Position(2)))
    }

    @Test
    fun testBoardGet() {
        val board = Board(listOf(Player.X, null, Player.O, null, null, null, null, null, null))
        assertEquals(Player.X, board.get(Position(0)))
        assertNull(board.get(Position(1)))
        assertEquals(Player.O, board.get(Position(2)))
    }

    @Test
    fun testBoardPlaceSuccess() {
        val initialBoard = Board()
        val newBoard = initialBoard.place(Position(4), Player.X)

        // Check that the original board is unchanged (immutability)
        assertNull(initialBoard.get(Position(4)))
        // Check the new board state
        assertEquals(Player.X, newBoard.get(Position(4)))
        assertEquals(9, newBoard.cells.size)
    }

    @Test
    fun testBoardPlaceOccupiedThrowsException() {
        val occupiedBoard = Board(listOf(Player.X, null, null, null, null, null, null, null, null))
        
        // Attempt to place another player in an occupied cell (Position(0))
        try {
            occupiedBoard.place(Position(0), Player.O)
            fail("Expected IllegalStateException when placing on occupied cell")
        } catch (e: IllegalStateException) {
            // Expected
        }
    }

    @Test
    fun testBoardEmptyPositions() {
        val board = Board()
        val empty = board.emptyPositions()
        // Should be 0 through 8 in ascending order
        assertEquals(listOf(Position(0), Position(1), Position(2), Position(3), Position(4), Position(5), Position(6), Position(7), Position(8)), empty)

        // Test partially filled board
        val partialBoard = Board(listOf(Player.X, null, null, null, null, null, null, null, null))
        val emptyPartial = partialBoard.emptyPositions()
        assertEquals(listOf(Position(1), Position(2), Position(3), Position(4), Position(5), Position(6), Position(7), Position(8)), emptyPartial)
    }

    @Test
    fun testBoardIsFull() {
        val fullBoard = Board(List(9) { Player.X })
        assertTrue(fullBoard.isFull())

        val emptyBoard = Board()
        assertFalse(emptyBoard.isFull())
    }

    @Test
    fun testBoardWinner() {
        // Test no winner
        val emptyBoard = Board()
        assertNull(emptyBoard.winner())

        // Test row winner (0, 1, 2)
        val rowWinnerBoard = Board(listOf(Player.X, Player.X, Player.X, null, null, null, null, null, null))
        assertEquals(Player.X, rowWinnerBoard.winner())

        // Test column winner (0, 3, 6)
        val colWinnerBoard = Board(listOf(Player.X, null, null, Player.X, null, null, Player.X, null, null))
        assertEquals(Player.X, colWinnerBoard.winner())

        // Test diagonal winner (0, 4, 8)
        val diagWinnerBoard = Board(listOf(Player.X, null, null, null, Player.X, null, null, null, Player.X))
        assertEquals(Player.X, diagWinnerBoard.winner())
    }

    // --- GameState Tests ---

    @Test
    fun testGameStateInitial() {
        // Example 1: s = GameState.initial(); s.currentPlayer == Player.X; s.board.emptyPositions().size == 9; s.winner == null; !s.isOver
        assertEquals(Player.X, initialGameState.currentPlayer)
        assertEquals(9, initialGameState.board.emptyPositions().size)
        assertNull(initialGameState.winner)
        assertFalse(initialGameState.isOver)
        assertFalse(initialGameState.isDraw)
    }

    @Test
    fun testGameStateMakeMoveSuccess() {
        // Example 2: GameState.initial().makeMove(Position(4))!!: board[Position(4)] == Player.X, currentPlayer == Player.O
        val nextState = initialGameState.makeMove(Position(4))
        assertNotNull(nextState)
        
        // Check board state
        assertEquals(Player.X, nextState!!.board.get(Position(4)))
        // Check turn alternation
        assertEquals(Player.O, nextState.currentPlayer)
        
        // Check derived properties
        assertNull(nextState.winner)
        assertFalse(nextState.isOver)
    }

    @Test
    fun testGameStateMakeMoveReturnsNullWhenOccupied() {
        // Example 5: After makeMove(Position(0)), makeMove(Position(0)) again returns null
        val stateAfterFirstMove = initialGameState.makeMove(Position(0))
        assertNotNull(stateAfterFirstMove)

        // Attempt to move again in the same spot
        val nextState = stateAfterFirstMove!!.makeMove(Position(0))
        assertNull(nextState)
        
        // Ensure state did not change after failed move attempt
        assertEquals(Player.O, stateAfterFirstMove!!.currentPlayer)
    }

    @Test
    fun testGameStateMakeMoveReturnsNullWhenGameOver() {
        // Example 3: Moves 0,3,1,4,2 (X at 0,1,2; O at 3,4): winner == Player.X, isOver == true, and any further makeMove returns null
        
        // X moves 0, 1, 2 (Wins)
        var state = initialGameState.makeMove(Position(0))!! // X at 0, Current=O
        state = state.makeMove(Position(3))!! // O at 3, Current=X
        state = state.makeMove(Position(1))!! // X at 1, Current=O
        state = state.makeMove(Position(4))!! // O at 4, Current=X
        state = state.makeMove(Position(2))!! // X at 2, Current=O. X wins (0,1,2)

        // Check game over state
        assertEquals(Player.X, state.winner)
        assertTrue(state.isOver)
        assertFalse(state.isDraw)

        // Attempt move when game is over
        val nextState = state.makeMove(Position(8))
        assertNull(nextState)
    }

    @Test
    fun testGameStateIsDraw() {
        // Example 4: Moves 0,1,2,4,3,5,7,6,8 (X at 0,2,3,7,8; O at 1,4,5,6): board full, winner == null, isDraw == true
        
        // Sequence of moves matching the contract example:
        // X moves: 0, 2, 3, 7, 8 (5 moves)
        // O moves: 1, 4, 5, 6 (4 moves)
        
        var state = initialGameState.makeMove(Position(0))!! // X at 0, Current=O
        state = state.makeMove(Position(1))!! // O at 1, Current=X
        state = state.makeMove(Position(2))!! // X at 2, Current=O
        state = state.makeMove(Position(4))!! // O at 4, Current=X
        state = state.makeMove(Position(3))!! // X at 3, Current=O
        state = state.makeMove(Position(5))!! // O at 5, Current=X
        state = state.makeMove(Position(7))!! // X at 7, Current=O
        state = state.makeMove(Position(6))!! // O at 6, Current=X
        state = state.makeMove(Position(8))!! // X at 8, Current=O. Board is full.

        // Check final state
        assertTrue(state.board.isFull())
        assertNull(state.winner)
        assertTrue(state.isDraw)
        assertTrue(state.isOver)
    }

    @Test
    fun testGameStateMakeMoveReturnsNullWhenAlreadyOver() {
        // Set up a winning state first (X wins on move 5)
        var state = initialGameState.makeMove(Position(0))!! // X at 0, Current=O
        state = state.makeMove(Position(3))!! // O at 3, Current=X
        state = state.makeMove(Position(1))!! // X at 1, Current=O
        state = state.makeMove(Position(4))!! // O at 4, Current=X
        state = state.makeMove(Position(2))!! // X at 2, Current=O. X wins (0,1,2)

        // State is over, try another move
        val nextState = state.makeMove(Position(8))
        assertNull(nextState)
    }
}