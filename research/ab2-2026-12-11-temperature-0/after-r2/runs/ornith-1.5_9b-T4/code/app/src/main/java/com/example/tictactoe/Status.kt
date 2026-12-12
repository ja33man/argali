package com.example.tictactoe

/**
 * Human-readable status line for a [GameState].
 *
 * Returns "Your turn" while the game is going on, "X wins" or "O wins" when
 * someone has won, and "Draw" when the board is full with no winner.
 */
fun statusText(state: GameState): String {
    if (state.winner == Player.X) return "X wins"
    if (state.winner == Player.O) return "O wins"
    if (state.isDraw) return "Draw"
    return "Your turn"
}
