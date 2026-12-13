package com.example.tictactoe

data class GameState(val board: Board, val currentPlayer: Player) {
    companion object {
        fun initial(): GameState = GameState(Board(), Player.X)
    }

    fun makeMove(position: Position): GameState? {
        val cell = board.get(position)
        if (cell != null || isOver) {
            return null
        }
        val newBoard = board.place(position, currentPlayer)
        return GameState(newBoard, currentPlayer.opponent)
    }

    val winner: Player?
        get() = board.winner()

    val isDraw: Boolean
        get() = board.isFull() && winner == null

    val isOver: Boolean
        get() = winner != null || board.isFull()
}
