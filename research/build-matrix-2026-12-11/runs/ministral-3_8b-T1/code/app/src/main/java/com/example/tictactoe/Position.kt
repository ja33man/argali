package com.example.tictactoe

@JvmInline
value class Position(val index: Int) {
    init {
        if (index !in 0..8) {
            throw IllegalArgumentException("Position index must be between 0 and 8")
        }
    }
}