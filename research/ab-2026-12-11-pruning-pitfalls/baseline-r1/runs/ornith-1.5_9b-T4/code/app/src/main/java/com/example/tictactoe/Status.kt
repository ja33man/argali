package com.example.tictactoe

/**
 * Pure status string for the current [GameState].
 *
 * "Your turn" while the game is going on, "X wins", "O wins" or "Draw"
 * otherwise.
 */
fun statusText(state: GameState): String {
    if (state.winner == Player.X) return "X wins"
    if (state.winner == Player.O) return "O wins"
    if (state.isDraw) return "Draw"
    return "Your turn"
}
