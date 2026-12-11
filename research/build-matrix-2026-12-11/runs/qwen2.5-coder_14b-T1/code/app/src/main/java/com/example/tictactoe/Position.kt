package com.example.tictactoe

@JvmInline
value class Position(val index: Int) {
    init {
        require(index in 0..8) { "Index must be in the range 0..8" }
    }
}