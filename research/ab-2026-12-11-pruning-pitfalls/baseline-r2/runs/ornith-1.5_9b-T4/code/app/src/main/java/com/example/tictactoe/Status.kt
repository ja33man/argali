package com.example.tictactoe

/**
 * Pure helper that turns a [GameState] into the human-facing status string
 * used by the Compose UI.
 */
fun statusText(state: GameState): String =
    when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
