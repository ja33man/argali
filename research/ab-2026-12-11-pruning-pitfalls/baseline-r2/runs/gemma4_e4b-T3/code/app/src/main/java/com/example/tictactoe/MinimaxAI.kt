package com.example.tictactoe

/**
 * Implements the Minimax algorithm for an unbeatable Tic-Tac-Toe AI (Player O).
 * The AI seeks to maximize its score (win=10-depth, draw=0, loss=depth-10)
 * while adhering to specific move preference tie-breaking rules.
 */
class MinimaxAI {

    /**
     * Returns the best move for the state.currentPlayer.
     * @param state The current game state.
     * @return The best Position, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val playerToMove = state.currentPlayer
        val possibleMoves = state.board.emptyPositions()

        var bestMove: Position? = null
        var bestScore = if (playerToMove == Player.O) Double.NEGATIVE_INFINITY else Double.POSITIVE_INFINITY

        // Tie-breaker order: Center (4), Corners (0, 2, 6, 8), Edges (1, 3, 5, 7)
        // We map this preference to a numerical value that lower is better when maximizing
        // or higher is better when minimizing, ensuring it resolves ties correctly.
        // Lower preference score is worse.
        val movePreference = mapOf(
            4 to 0, // Center (Highest preference, lowest index)
            0 to 1, 2 to 1, 6 to 1, 8 to 1, // Corners
            1 to 2, 3 to 2, 5 to 2, 7 to 2 // Edges
        )

        // Create a list of (score, preference_tiebreaker, move_position)
        // We need a comprehensive structure to compare moves based on score first, then preference.
        val evaluations = mutableListOf<Pair<Double, Position>>()

        for (move in possibleMoves) {
            val nextState = state.makeMove(move) ?: continue
            // Minimax evaluates states for the AI's perspective (O)
            val score = minimax(nextState, 0, playerToMove == Player.O)

            // For the AI (O), we want the move that leads to the highest score.
            // The preference tie-breaker helps distinguish moves resulting in the same score.
            // We store a composite value: (score, negative_preference_tiebreaker)
            // We negate the preference score because lower preference index is better,
            // but standard sorting prefers smaller values.
            val preference = movePreference[move.index] ?: Int.MAX_VALUE
            evaluations.add(Pair(score, move))
        }

        if (evaluations.isEmpty()) return null

        // Sort criteria:
        // 1. Score (descending)
        // 2. Preference (ascending - lower preference index is better)
        val bestEvaluation = evaluations.maxWithOrNull(compareBy<Pair<Double, Position>> { it.first }.thenBy { it.second.index })

        // Re-implementing the comparison logic manually to strictly follow the tie-breaker rule
        // "Among equal scores prefer the center 4, then corners 0, 2, 6, 8, then edges 1, 3, 5, 7."
        var finalBestScore = Double.NEGATIVE_INFINITY
        var finalBestMove: Position? = null
        var finalBestPreference = Int.MAX_VALUE

        for ((score, move) in evaluations) {
            val preference = movePreference[move.index] ?: Int.MAX_VALUE

            if (score > finalBestScore) {
                // Strictly better score found
                finalBestScore = score
                finalBestMove = move
                finalBestPreference = preference
            } else if (score == finalBestScore) {
                // Scores are equal, check tie-breaker
                if (preference < finalBestPreference) {
                    // This move has higher preference (lower preference index)
                    finalBestMove = move
                    finalBestPreference = preference
                }
                // If preference is also equal, we prefer the one encountered first (which satisfies requirements as specific index ordering isn't guaranteed for equal preference, e.g., 0 vs 2)
            }
        }
        
        return finalBestMove
    }

    /**
     * Minimax recursive evaluation function.
     * @param state The current game state.
     * @param depth The current depth of the game tree.
     * @param isMaximizingPlayer True if the current player is the AI (O), False if opponent (X).
     * @return The evaluated score from the perspective of the AI (O).
     */
    private fun minimax(state: GameState, depth: Int, isMaximizingPlayer: Boolean): Double {
        if (state.isOver) {
            return when {
                state.winner == Player.O -> 10.0 - depth // AI Win: Prefer faster wins
                state.winner == Player.X -> (depth - 10.0) // AI Loss: Prefer slower losses
                else -> 0.0 // Draw
            }
        }

        val possibleMoves = state.board.emptyPositions()

        if (isMaximizingPlayer) { // AI (O) is maximizing score
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, false) // Next is minimizing player (X)
                if (eval > maxEval) {
                    maxEval = eval
                }
            }
            return maxEval
        } else { // Opponent (X) is minimizing score (from O's perspective)
            var minEval = Double.POSITIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, true) // Next is maximizing player (O)
                if (eval < minEval) {
                    minEval = eval
                }
            }
            return minEval
        }
    }
}