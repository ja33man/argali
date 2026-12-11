package com.example.tictactoe

fun statusText(state: GameState): String {
    return when (state.winner) {
        Player.X -> "X wins"
        Player.O -> "O wins"
        null -> if (state.isDraw) "Draw" else "Your turn"
    }
}