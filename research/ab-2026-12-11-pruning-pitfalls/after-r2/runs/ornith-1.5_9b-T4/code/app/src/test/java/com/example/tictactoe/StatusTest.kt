package com.example.tictactoe

import org.junit.Assert.assertEquals
import org.junit.Test

// Written by hand for the benchmark (the test author model left this file empty).
class StatusTest {
    private fun state(vararg cells: Char, next: Player = Player.X): GameState =
        GameState(Board(cells.map { if (it == 'X') Player.X else if (it == 'O') Player.O else null }), next)

    @Test
    fun initialStateIsYourTurn() {
        assertEquals("Your turn", statusText(GameState.initial()))
    }

    @Test
    fun gameInProgressIsYourTurn() {
        // X at 0, O at 4, X to move again.
        assertEquals("Your turn", statusText(state('X', '.', '.', '.', 'O', '.', '.', '.', '.')))
    }

    @Test
    fun xOwningTopRowWins() {
        // X X X / O O . / . . .
        assertEquals("X wins", statusText(state('X', 'X', 'X', 'O', 'O', '.', '.', '.', '.', next = Player.O)))
    }

    @Test
    fun oOwningDiagonalWins() {
        // O X X / X O . / . . O : O has 0-4-8.
        assertEquals("O wins", statusText(state('O', 'X', 'X', 'X', 'O', '.', '.', '.', 'O')))
    }

    @Test
    fun fullBoardWithoutLineIsDraw() {
        // X O X / X O O / O X X : no line of three.
        assertEquals("Draw", statusText(state('X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X', next = Player.O)))
    }
}
