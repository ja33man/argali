package com.example.tictactoe

fun statusText(state: GameState): String {
    if (state.winner != null) {
        return if (state.winner == Player.X) "X wins" else "O wins"
    }
    if (state.isDraw) {
        return "Draw"
    }
    // If the game is not over, it must be the current player's turn
    return "Your turn"
}
