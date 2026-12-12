package com.example.tictactoe

fun statusText(state: GameState): String {
    return when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
}
