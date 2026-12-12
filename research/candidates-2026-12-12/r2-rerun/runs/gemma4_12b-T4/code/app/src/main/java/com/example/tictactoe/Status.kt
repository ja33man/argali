package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.Player

fun statusText(state: GameState): String {
    val winner = state.winner
    if (winner == Player.X) {
        return "X wins"
    }
    if (winner == Player.O) {
        return "O wins"
    }
    if (state.isDraw) {
        return "Draw"
    }
    return "Your turn"
}
