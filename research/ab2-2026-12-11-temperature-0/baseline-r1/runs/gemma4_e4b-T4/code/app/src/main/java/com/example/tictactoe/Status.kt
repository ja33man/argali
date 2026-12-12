package com.example.tictactoe

/**
 * Pure function to determine the status text of the game based on the current GameState.
 *
 * @param state The current state of the game.
 * @return A string describing the game status ("X wins", "O wins", "Draw", or "Your turn").
 */
fun statusText(state: GameState): String {
    return when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
}