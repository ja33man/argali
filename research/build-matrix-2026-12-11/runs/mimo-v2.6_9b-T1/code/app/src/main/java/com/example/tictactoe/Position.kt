package com.example.tictactoe

/**
 * One cell of the 3x3 board, in row-major order:
 *
 *   0 1 2
 *   3 4 5
 *   6 7 8
 */
@JvmInline
value class Position(val index: Int) {

    init {
        require(index in 0..8) { "Position index must be in 0..8, was $index" }
    }
}