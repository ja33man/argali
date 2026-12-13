package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.Player

fun statusText(state: GameState): String {
    return when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        else -> "Your turn"
    }
}
