package com.example.tictactoe

fun statusText(state: GameState): String {
    return when {
        state.winner != null -> "${state.winner} wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
}