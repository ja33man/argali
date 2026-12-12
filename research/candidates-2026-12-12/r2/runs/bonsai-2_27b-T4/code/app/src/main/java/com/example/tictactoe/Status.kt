package com.example.tictactoe

fun statusText(state: GameState): String {
    val winner = state.winner
    return when {
        winner == Player.X -> "X wins"
        winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
}
