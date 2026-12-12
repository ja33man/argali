package com.example.tictactoe

/**
 * Pure function to determine the status text of the game.
 * X is the human player.
 */
fun statusText(state: GameState): String {
    return when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
}