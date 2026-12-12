package com.example.tictactoe

/**
 * Implements the Minimax AI for Tic-Tac-Toe.
 * The AI is stateless and uses pure Kotlin logic.
 */
class MinimaxAI {

    /**
     * Determines the best move for the current player in the given game state.
     *
     * @param state The current GameState.
     * @return The best Position to move to, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) {
            return null // Should be covered by isOver, but for safety
        }

        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null

        // Tie-breaking order: Center (4), Corners (0, 2, 6, 8), Edges (1, 3, 5, 7)
        val movePriority = { pos: Position ->
            when (pos.index) {
                4 -> 0 // Center
                0, 2, 6, 8 -> 1 // Corners
                1, 3, 5, 7 -> 2 // Edges
                else -> 3 // Should not happen
            }
        }

        // Sort moves based on priority first, then by index for stable tie-breaking
        val sortedMoves = possibleMoves.sortedWith(compareBy<Position> { movePriority(it) }.thenBy { it.index })

        for (move in sortedMoves) {
            val nextState = state.makeMove(move)
            if (nextState == null) continue // Should not happen if emptyPositions is correct

            // The score returned by minimax is from the perspective of the player whose turn it *was* (state.currentPlayer).
            // Since we are evaluating the move for state.currentPlayer, we call minimax on the resulting state
            // where the opponent (nextState.currentPlayer) is about to move.
            // The minimax function returns the score for the player who *started* the evaluation (state.currentPlayer).
            val score = minimax(nextState, 0, state.currentPlayer)

            if (score > bestScore) {
                bestScore = score
                bestMove = move
            } else if (score == bestScore) {
                // If scores are equal, the sorting already handled the tie-breaking based on priority.
                // Since we iterate over sortedMoves, the first one encountered with the best score
                // will be the one with the highest priority, so we only update if score > bestScore.
                // However, to be absolutely safe against floating point issues or complex tie-breaking logic,
                // we rely on the initial sorting and only update on strictly better scores.
                // If we reach here with score == bestScore, the current bestMove is already the highest priority one found so far.
            }
        }

        return bestMove
    }

    /**
     * Minimax recursive function.
     *
     * @param state The current game state.
     * @param depth The current depth of the search tree.
     * @param maximizingPlayer The player whose perspective we are scoring for (the player who made the initial move leading to this state).
     * @return The score from the perspective of the maximizingPlayer.
     */
    private fun minimax(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        if (state.isOver) {
            return evaluate(state, depth, maximizingPlayer)
        }

        val currentPlayer = state.currentPlayer
        val isMaximizing = (currentPlayer == maximizingPlayer)

        if (isMaximizing) {
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val evaluation = minimax(nextState, depth + 1, maximizingPlayer)
                maxEval = Math.max(maxEval, evaluation)
            }
            return maxEval
        } else { // Minimizing player (opponent)
            var minEval = Double.POSITIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val evaluation = minimax(nextState, depth + 1, maximizingPlayer)
                minEval = Math.min(minEval, evaluation)
            }
            return minEval
        }
    }

    /**
     * Evaluates the terminal state based on the perspective of the maximizingPlayer.
     * Score: win = 10 - depth, loss = depth - 10, draw = 0.
     */
    private fun evaluate(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        if (state.winner == maximizingPlayer) {
            // Win: 10 - depth (prefer faster wins)
            return 10.0 - depth
        } else if (state.winner != null) {
            // Loss: depth - 10 (prefer slower losses)
            return depth - 10.0
        } else {
            // Draw
            return 0.0
        }
    }
}