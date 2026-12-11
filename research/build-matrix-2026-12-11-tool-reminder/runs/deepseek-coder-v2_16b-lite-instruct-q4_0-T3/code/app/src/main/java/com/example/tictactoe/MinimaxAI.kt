package com.example.tictactoe

class MinimaxAI {
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null
        return minimax(state, state.currentPlayer, 0)
    }

    private fun minimax(state: GameState, player: Player, depth: Int): Position? {
        if (state.isOver) return null

        if (state.winner != null) {
            return if (state.winner == player) Position(10 - depth) else Position(depth - 10)
        }

        val emptyPositions = state.board.emptyPositions()
        if (emptyPositions.isEmpty()) return null

        var bestScore = if (player == Player.X) Int.MIN_VALUE else Int.MAX_VALUE
        var bestMove: Position? = null

        for (position in emptyPositions) {
            val newState = state.makeMove(position) ?: continue
            val score = minimax(newState, player.opponent, depth + 1) ?: continue

            if (player == Player.X) {
                if (score > bestScore) {
                    bestScore = score
                    bestMove = position
                }
            } else {
                if (score < bestScore) {
                    bestScore = score
                    bestMove = position
                }
            }
        }

        return if (bestMove != null) bestMove else null
    }
}