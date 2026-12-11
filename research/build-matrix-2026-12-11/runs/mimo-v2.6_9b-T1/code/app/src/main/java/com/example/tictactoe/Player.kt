package com.example.tictactoe

/**
 * The two players of tic-tac-toe.
 *
 * X always moves first and the players alternate turns.
 */
enum class Player {
    X,
    O;

    val opponent: Player
        get() = if (this == Player.X) Player.O else Player.X
}