package com.example.tictactoe

class MinimaxAI {
    companion object {
        // Priority order for tie-breaking: center, corners, edges
        private val positionPriority = listOf(4, 0, 2, 6, 8, 1, 3, 5, 7)
    }

    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        var bestScore = if (state.currentPlayer == Player.O) Int.MIN_VALUE else Int.MAX_VALUE
        var bestMove: Position? = null

        for (position in state.board.emptyPositions()) {
            val newState = state.makeMove(position) ?: continue
            val score = minimax(newState, depth = 0, isMaximizing = state.currentPlayer == Player.O)

            if ((state.currentPlayer == Player.O && score > bestScore) || 
                (state.currentPlayer != Player.O && score < bestScore)) {
                bestScore = score
                bestMove = position
            } else if (score == bestScore) {
                // Tie-breaker: prefer center, then corners, then edges
                val currentPriority = positionPriority.indexOf(position.index)
                val bestPriority = positionPriority.indexOf(bestMove!!.index)
                if (currentPriority < bestPriority) {
                    bestMove = position
                }
            }
        }

        return bestMove
    }

    private fun minimax(state: GameState, depth: Int, isMaximizing: Boolean): Int {
        if (state.isOver) {
            return when {
                state.winner == Player.O -> 10 - depth
                state.winner == Player.X -> depth - 10
                else -> 0
            }
        }

        if (isMaximizing) {
            var maxEval = Int.MIN_VALUE
            for (position in state.board.emptyPositions()) {
                val newState = state.makeMove(position) ?: continue
                val eval = minimax(newState, depth + 1, false)
                maxEval = maxOf(maxEval, eval)
            }
            return maxEval
        } else {
            var minEval = Int.MAX_VALUE
            for (position in state.board.emptyPositions()) {
                val newState = state.makeMove(position) ?: continue
                val eval = minimax(newState, depth + 1, true)
                minEval = minOf(minEval, eval)
            }
            return minEval
        }
    }
}