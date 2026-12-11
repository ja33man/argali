package com.example.tictactoe

fun statusText(state: GameState): String = when {
    state.winner == Player.X -> "X wins"
    state.winner == Player.O -> "O wins"
    state.isDraw -> "Draw"
    else -> "Your turn"
}
