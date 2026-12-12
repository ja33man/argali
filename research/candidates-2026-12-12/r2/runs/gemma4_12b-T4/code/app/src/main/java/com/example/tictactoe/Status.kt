package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.Player

fun statusText(state: GameState): String {
    val winner = state.winner
    if (winner == Player.X) {
        return "X wins"
    } else if (winner == Player.O) {
        return "O wins"
    } else if (state.isDraw) {
        return "Draw"
    } else {
        return "Your turn"
    }
}
