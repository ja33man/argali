package com.example.tictactoe

/**
 * Pure function to determine the status text of the game.
 *
 * @param state The current game state.
 * @return A string describing the game status ("X wins", "O wins", "Draw", or "Your turn").
 */
fun statusText(state: GameState): String {
    if (state.winner != null) {
        return "${state.winner} wins"
    }
    if (state.isDraw) {
        return "Draw"
    }
    // If the game is not over and there is no winner, it must be the current player's turn.
    return "Your turn"
}