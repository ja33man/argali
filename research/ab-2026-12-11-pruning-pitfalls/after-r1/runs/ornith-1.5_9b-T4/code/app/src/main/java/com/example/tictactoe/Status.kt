package com.example.tictactoe

/**
 * Human-readable status line for a [GameState]: "X wins", "O wins", "Draw" or
 * "Your turn" while the game is still going. Pure Kotlin, no Android imports.
 */
fun statusText(state: GameState): String =
    when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
