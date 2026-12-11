package com.example.tictactoe

fun statusText(state: GameState): String {
    return when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        state.currentPlayer == Player.X -> "Your turn"
        state.currentPlayer == Player.O -> "AI's turn" // Should not happen if UI logic is correct, but for completeness.
        else -> "Your turn" // Should cover initial state
    }
}
