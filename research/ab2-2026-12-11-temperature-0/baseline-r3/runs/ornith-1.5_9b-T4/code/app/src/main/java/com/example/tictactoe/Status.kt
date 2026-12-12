package com.example.tictactoe

/**
 * Pure status string for a [GameState].
 *
 * Returns "X wins", "O wins", "Draw" when the game is over, otherwise
 * "Your turn".
 */
fun statusText(state: GameState): String {
    if (state.winner == Player.X) return "X wins"
    if (state.winner == Player.O) return "O wins"
    if (state.isDraw) return "Draw"
    return "Your turn"
}
