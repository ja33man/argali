package com.example.tictactoe

class MinimaxAI {

    /**
     * Returns the best move for the state.currentPlayer according to Minimax search
     * with specified scoring and tie-breaking rules. Returns null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) return null

        val moveScores = mutableListOf<Pair<Double, Position>>()

        for (move in possibleMoves) {
            val nextState = state.makeMove(move)!!
            // Start search at depth 1, evaluating the outcome for the current player
            val score = minimax(nextState, 1, state.currentPlayer)
            moveScores.add(Pair(score, move))
        }

        if (moveScores.isEmpty()) return null

        // Find the maximum score achieved
        val maxScore = moveScores.maxOfOrNull { it.first } ?: Double.NEGATIVE_INFINITY

        // Filter for moves achieving the max score
        val bestMoves = moveScores.filter { it.first == maxScore }.map { it.second }

        // Apply tie-breaking logic to select the single best move
        return selectBestMoveByTieBreaker(bestMoves)
    }

    /**
     * Minimax evaluation function.
     * It returns the score relative to the initialPlayer provided when bestMove was called.
     *
     * @param state The current game state.
     * @param depth The depth of this state from the root call (depth of the move leading here + 1).
     * @param initialPlayer The player whose score we are trying to maximize/minimize.
     */
    private fun minimax(state: GameState, depth: Int, initialPlayer: Player): Double {
        if (state.isOver) {
            return when {
                state.winner == initialPlayer -> 10.0 - depth // Initial player wins: prefer faster wins (smaller depth)
                state.winner == initialPlayer.opponent -> depth - 10.0 // Initial player loses: prefer slower losses (larger depth)
                else -> 0.0 // Draw
            }
        }

        val currentPlayer = state.currentPlayer
        val isMaximizingPlayer = (currentPlayer == initialPlayer)

        if (isMaximizingPlayer) {
            // Current player is the initial player, trying to maximize score
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val evaluation = minimax(nextState, depth + 1, initialPlayer)
                maxEval = maxOf(maxEval, evaluation)
            }
            return maxEval
        } else {
            // Current player is the opponent, trying to minimize score for the initial player
            var minEval = Double.POSITIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val evaluation = minimax(nextState, depth + 1, initialPlayer)
                minEval = minOf(minEval, evaluation)
            }
            return minEval
        }
    }

    /**
     * Selects the best move based on tie-breaking rules: Center (4) > Corners (0, 2, 6, 8) > Edges (1, 3, 5, 7).
     * Among moves with equal score, the one preferred by tie-breaking rules is chosen.
     */
    private fun selectBestMoveByTieBreaker(bestMoves: List<Position>): Position {
        if (bestMoves.isEmpty()) throw IllegalStateException("Cannot select best move from empty list of best moves.")

        // Selects the move that minimizes the comparison result.
        // Tie-breaking hierarchy:
        // 1. Lowest priority score (0 < 1 < 2) based on position type (Center > Corner > Edge).
        // 2. Lowest index wins as secondary sort.
        return bestMoves.minWith(compareBy<Position> { move ->
            // Priority 0: Center (4)
            // Priority 1: Corners (0, 2, 6, 8)
            // Priority 2: Edges (1, 3, 5, 7)
            when (move.index) {
                4 -> 0
                in listOf(0, 2, 6, 8) -> 1
                else -> 2
            }
        }.thenBy { it.index })
    }
}