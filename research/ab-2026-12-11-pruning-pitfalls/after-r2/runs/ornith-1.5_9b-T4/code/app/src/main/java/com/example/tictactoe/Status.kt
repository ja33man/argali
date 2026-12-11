package com.example.tictactoe

/**
 * Pure, Android-free status string for a [GameState].
 *
 * Returns "X wins", "O wins", "Draw" when the game is over, or "Your turn"
 * while it is still going.
 */
fun statusText(state: GameState): String {
    if (state.winner == Player.X) return "X wins"
    if (state.winner == Player.O) return "O wins"
    if (state.isDraw) return "Draw"
    return "Your turn"
}
