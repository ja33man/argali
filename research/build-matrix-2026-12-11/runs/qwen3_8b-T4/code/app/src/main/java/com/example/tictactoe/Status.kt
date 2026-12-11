package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.Player

fun statusText(state: GameState): String {
    if (state.isOver) {
        if (state.winner == Player.X) {
            return "X wins"
        } else if (state.winner == Player.O) {
            return "O wins"
        } else {
            return "Draw"
        }
    } else {
        return "Your turn"
    }
}