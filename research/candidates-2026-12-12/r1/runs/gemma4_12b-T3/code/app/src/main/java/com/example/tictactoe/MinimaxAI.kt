package com.example.tictactoe

class MinimaxAI {

    /**
     * Returns the best move for the current player.
     * Score: win = 10 - depth, loss = depth - 10, draw = 0.
     * Tie-break: center (4), then corners (0, 2, 6, 8), then edges (1, 3, 5, 7).
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val moves = state.board.emptyPositions()
        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        // Tie-break order: center, corners, edges
        val tieBreakOrder = listOf(4, 0, 2, 6, 8, 1, 3, 5, 7)

        for (pos in moves) {
            val nextState = state.makeMove(pos)
            if (nextState == null) continue

            val score = minimax(nextState, 0, false)
            if (score > bestScore) {
                bestScore = score
                bestMove = pos
            } else if (score == bestScore) {
                val currentBestIndex = bestMove?.index ?: 99
                val currentPosIndex = pos.index
                if (tieBreakOrder.indexOf(currentPosIndex) < tieBreakOrder.indexOf(currentBestIndex)) {
                    bestMove = pos
                }
            }
        }

        return bestMove
    }

    private fun minimax(state: GameState, depth: Int, isMaximizing: Boolean): Int {
        val winner = state.winner
        if (winner != null) {
            return if (winner == Player.X) {
                10 - depth
            } else {
                -10 + depth
            }
        }

        if (state.isDraw) return 0

        val moves = state.board.emptyPositions()
        return if (state.currentPlayer == Player.X) {
            var maxEval = Int.MIN_VALUE
            for (pos in moves) {
                val nextState = state.makeMove(pos)
                if (nextState != null) {
                    maxEval = maxOf(maxEval, minimax(nextState, depth + 1, false))
                }
            }
            maxEval
        } else {
            var minEval = Int.MAX_VALUE
            for (pos in moves) {
                val nextState = state.makeMove(pos)
                if (nextState != null) {
                    minEval = minOf(minEval, minimax(nextState, depth + 1, true))
                }
            }
            minEval
        }
    }
}
