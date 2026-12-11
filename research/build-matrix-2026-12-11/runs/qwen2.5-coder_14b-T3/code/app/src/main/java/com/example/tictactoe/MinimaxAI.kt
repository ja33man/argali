package com.example.tictactoe

class MinimaxAI {

    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val emptyPositions = state.board.emptyPositions()
        var bestMove: Position? = null
        var bestScore = Int.MIN_VALUE

        for (position in emptyPositions) {
            val nextState = state.makeMove(position)!!
            val score = minimax(nextState, false)

            if (score > bestScore) {
                bestScore = score
                bestMove = position
            }
        }

        return bestMove
    }

    private fun minimax(state: GameState, maximizingPlayer: Boolean): Int {
        if (state.isOver) {
            return when {
                state.winner == Player.X -> -10
                state.winner == Player.O -> 10
                else -> 0
            }
        }

        val emptyPositions = state.board.emptyPositions()
        return if (maximizingPlayer) {
            var bestScore = Int.MIN_VALUE
            for (position in emptyPositions) {
                val nextState = state.makeMove(position)!!
                bestScore = maxOf(bestScore, minimax(nextState, false))
            }
            bestScore
        } else {
            var bestScore = Int.MAX_VALUE
            for (position in emptyPositions) {
                val nextState = state.makeMove(position)!!
                bestScore = minOf(bestScore, minimax(nextState, true))
            }
            bestScore
        }
    }
}