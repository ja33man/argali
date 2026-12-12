package com.example.tictactoe

/**
 * Minimax AI for Tic-Tac-Toe.
 * Stateless and safe to reuse.
 */
class MinimaxAI {

    /**
     * Returns the best move for state.currentPlayer, or null when state.isOver.
     * Scoring: win = 10 - depth, loss = depth - 10, draw = 0.
     * Tie-breaker: center (4) > corners (0,2,6,8) > edges (1,3,5,7).
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val emptyPositions = state.board.emptyPositions()

        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        for (position in emptyPositions) {
            val nextBoard = state.board.place(position, state.currentPlayer)
            val nextState = GameState(nextBoard, state.currentPlayer.opponent)
            val score = minimax(nextState, depth = 0)

            if (score > bestScore) {
                bestScore = score
                bestMove = position
            } else if (score == bestScore && bestMove != null) {
                // Tie-breaker: prefer center, then corners, then edges
                val currentPriority = getPriority(bestMove)
                val newPriority = getPriority(position)
                if (newPriority < currentPriority) {
                    bestMove = position
                }
            }
        }

        return bestMove
    }

    /**
     * Minimax recursive function.
     * Returns score from the perspective of state.currentPlayer:
     * positive = good for currentPlayer, negative = bad for currentPlayer.
     */
    private fun minimax(state: GameState, depth: Int): Int {
        if (state.isOver) {
            return when {
                state.winner == Player.X -> -10 + depth // X wins (bad for current player)
                state.winner == Player.O -> 10 - depth   // O wins (good for current player)
                else -> 0                               // draw
            }
        }

        val currentPlayer = state.currentPlayer
        val emptyPositions = state.board.emptyPositions()

        if (emptyPositions.isEmpty()) {
            return 0 // draw
        }

        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        for (position in emptyPositions) {
            val nextBoard = state.board.place(position, currentPlayer)
            val nextState = GameState(nextBoard, currentPlayer.opponent)
            val score = minimax(nextState, depth + 1)

            if (score > bestScore) {
                bestScore = score
                bestMove = position
            } else if (score == bestScore && bestMove != null) {
                // Tie-breaker: prefer center, then corners, then edges
                val currentPriority = getPriority(bestMove)
                val newPriority = getPriority(position)
                if (newPriority < currentPriority) {
                    bestMove = position
                }
            }
        }

        return bestScore
    }

    /**
     * Returns a priority value for tie-breaking: lower is better.
     * Center (4) = 0, Corners (0,2,6,8) = 1, Edges (1,3,5,7) = 2
     */
    private fun getPriority(position: Position): Int {
        return when (position.index) {
            4 -> 0 // center
            in listOf(0, 2, 6, 8) -> 1 // corners
            else -> 2 // edges
        }
    }
}
