package com.example.tictactoe

@JvmInline
value class Position(val index: Int) {
    init {
        require(index in 0..8) { "Index must be between 0 and 8" }
    }
}
