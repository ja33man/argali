package com.example.tictactoe

fun statusText(state: GameState): String {
    return when {
        state.winner != null -> "${state.winner} wins"
        state.isDraw -> "Draw"
        state.currentPlayer == Player.X -> "Your turn"
        else -> "O's turn"
    }
}
