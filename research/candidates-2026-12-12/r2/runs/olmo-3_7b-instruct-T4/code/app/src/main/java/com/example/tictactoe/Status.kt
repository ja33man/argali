package com.example.tictactoe

import com.example.tictactoe.GameState

object Status {
    fun statusText(state: GameState): String {
        when (state) {
            state.winner == Player.X -> "X wins"
            state.winner == Player.O -> "O wins"
            state.isDraw -> "Draw"
            else -> "Your turn"
        }
    }
}
