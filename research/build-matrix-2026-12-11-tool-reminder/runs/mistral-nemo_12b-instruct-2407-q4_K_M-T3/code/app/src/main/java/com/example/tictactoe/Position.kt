package com.example.tictactoe

@JvmInline
value class Position(val index: Int) {
    init {
        require(index in 0..8) { "Position index must be in 0..8, was $index" }
    }
}
