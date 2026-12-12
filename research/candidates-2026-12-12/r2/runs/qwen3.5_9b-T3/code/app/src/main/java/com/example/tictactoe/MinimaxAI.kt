package com.example.tictactoe

/**
 * Minimax AI for Tic-Tac-Toe.
 * Stateless and safe to reuse.
 */
class MinimaxAI {

    /**
     * Returns the best move for state.currentPlayer, or null when state.isOver.
     * Scoring: win = 10 - depth, loss = depth - 10, draw = 0.
     * Tie-breaker: center (4) > corners (0,2,6,8 in order) > edges (1,3,5,7 in order).
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val emptyPositions = state.board.emptyPositions()
        if (emptyPositions.isEmpty()) return null

        // Use minimax with alpha-beta pruning and position tie-breaker
        var bestScore = Int.MIN_VALUE
        var bestPosition: Position? = null

        for (position in emptyPositions) {
            val nextState = state.makeMove(position)!!
            val score = minimax(nextState, -Infinity, Infinity, depth = 1)
            
            // Apply tie-breaker only when scores are equal
            if (bestPosition == null || score > bestScore || 
                (score == bestScore && positionPriority(position.index) > positionPriority(bestPosition.index))) {
                bestScore = score
                bestPosition = position
            }
        }

        return bestPosition
    }

    private fun positionPriority(index: Int): Int {
        // Center is highest priority, then corners in order 0,2,6,8, then edges 1,3,5,7
        if (index == 4) return 100
        if (index == 0) return 90
        if (index == 2) return 80
        if (index == 6) return 70
        if (index == 8) return 60
        // Edges: prefer lower index within the edge group
        if (index == 1) return 50
        if (index == 3) return 40
        if (index == 5) return 30
        if (index == 7) return 20
        return 0
    }

    private fun minimax(
        state: GameState,
        alpha: Int,
        beta: Int,
        depth: Int
    ): Int {
        // Terminal states - evaluate from perspective of currentPlayer
        if (state.winner == Player.X) {
            return if (state.currentPlayer == Player.X) {
                10 - depth
            } else {
                depth - 10
            }
        }

        if (state.winner == Player.O) {
            return if (state.currentPlayer == Player.O) {
                10 - depth
            } else {
                depth - 10
            }
        }

        if (state.isDraw) {
            return 0
        }

        val currentPlayer = state.currentPlayer
        val emptyPositions = state.board.emptyPositions()

        if (emptyPositions.isEmpty()) {
            return 0 // Draw by full board
        }

        // Maximize for X, minimize for O
        if (currentPlayer == Player.X) {
            var maxEval = Int.MIN_VALUE
            var alphaLocal = alpha
            var betaLocal = beta
            for (position in emptyPositions) {
                val nextState = state.makeMove(position)!!
                val eval = minimax(nextState, alphaLocal, betaLocal, depth + 1)
                maxEval = maxOf(maxEval, eval)
                alphaLocal = maxOf(alphaLocal, eval)
                if (betaLocal <= alphaLocal) break // Beta cutoff
            }
            return maxEval
        } else {
            var minEval = Int.MAX_VALUE
            var alphaLocal = alpha
            var betaLocal = beta
            for (position in emptyPositions) {
                val nextState = state.makeMove(position)!!
                val eval = minimax(nextState, alphaLocal, betaLocal, depth + 1)
                minEval = minOf(minEval, eval)
                betaLocal = minOf(betaLocal, eval)
                if (betaLocal <= alphaLocal) break // Alpha cutoff
            }
            return minEval
        }
    }

    private companion object {
        const val Infinity = Int.MAX_VALUE
    }
}
