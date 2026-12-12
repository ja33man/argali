package com.example.tictactoe

/**
 * Pure function to determine the game status text based on the current GameState.
 */
fun statusText(state: GameState): String {
    return when {
        state.winner != null -> if (state.winner == Player.X) "X wins" else "O wins"
        state.isDraw -> "Draw"
        state.currentPlayer == Player.X -> "Your turn"
        else -> "AI is thinking" // Should only happen if currentPlayer is O and game is not over
    }
}