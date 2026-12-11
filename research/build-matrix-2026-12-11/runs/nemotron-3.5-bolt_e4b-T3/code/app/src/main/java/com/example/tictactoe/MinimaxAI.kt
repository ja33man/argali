package com.example.tictactoe

/**
 * Implements the Minimax AI for Tic-Tac-Toe.
 * Stateless and safe to reuse.
 */
class MinimaxAI {

    // Helper to get priority: 0 (Center) < 1 (Corners) < 2 (Edges)
    private fun getPriority(position: Position): Double = when (position.index) {
        4 -> 0.0
        0, 2, 6, 8 -> 1.0
        1, 3, 5, 7 -> 2.0
        else -> 3.0
    }

    /**
     * Finds the best move for the state.currentPlayer using Minimax search.
     *
     * @param state The current GameState.
     * @return The best Position, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val emptyPositions = state.board.emptyPositions()
        if (emptyPositions.isEmpty()) {
            return null
        }

        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null
        var bestMovePriority = Double.POSITIVE_INFINITY // Use priority for tie-breaking

        // Candidates sorted by priority (lower is better tie-breaker)
        val candidates = emptyPositions.sortedBy { getPriority(it) }

        for (move in candidates) {
            val nextState = state.makeMove(move) ?: continue
            
            // Evaluate the resulting state based on the perspective of Player X (the starting player)
            // Start depth at 1 as the move just completed the first step.
            val score = minimax(nextState, 1)

            // Determine if this move is better than the current best move
            if (score > bestScore) {
                bestScore = score
                bestMove = move
                bestMovePriority = getPriority(move)
            } else if (score == bestScore) {
                // Tie-breaker: prefer moves with lower priority value (Center -> Corner -> Edge)
                val currentPriority = getPriority(move)
                if (currentPriority < bestMovePriority) {
                    bestMove = move
                    bestMovePriority = currentPriority
                }
            }
        }

        return bestMove
    }

    /**
     * Recursive Minimax function. Evaluates score from the perspective of Player X.
     * Score: win (X) = 10 - depth, loss (X) = depth - 10, draw = 0.
     * @param state The current state in the search.
     * @param depth The current depth of the search (1 for the first move made).
     * @return The minimax score from this state relative to Player X.
     */
    private fun minimax(state: GameState, depth: Int): Double {
        if (state.isOver) {
            return when (state.winner) {
                Player.X -> (10.0 - depth)
                Player.O -> (depth - 10.0)
                null -> 0.0 // Draw
            }
        }

        val currentPlayer = state.currentPlayer
        
        if (currentPlayer == Player.X) {
            // Maximizing player (X) aims for the highest score
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move) ?: continue
                val eval = minimax(nextState, depth + 1)
                maxEval = Math.max(maxEval, eval)
            }
            return maxEval
        } else {
            // Minimizing player (O) aims for the lowest score (from X's perspective)
            var minEval = Double.POSITIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move) ?: continue
                val eval = minimax(nextState, depth + 1)
                minEval = Math.min(minEval, eval)
            }
            return minEval
        }
}
    }
}