package com.example.tictactoe

/**
 * Implements the Minimax AI for Tic-Tac-Toe.
 * The AI is stateless and safe to reuse.
 */
class MinimaxAI {

    // Scoring constants
    private val WIN_SCORE = 10
    private val DRAW_SCORE = 0
    private val LOSS_SCORE = -10

    /**
     * Finds the best move for the current player in the given game state.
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
            return null
        }

        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        // Tie-breaking order: Center (4), Corners (0, 2, 6, 8), Edges (1, 3, 5, 7)
        val tieBreakerOrder = listOf(
            Position(4), // Center
            Position(0), Position(2), Position(6), Position(8), // Corners
            Position(1), Position(3), Position(5), Position(7)  // Edges
        )

        // Iterate through moves, prioritizing based on tie-breaker rules if scores are equal
        for (move in possibleMoves) {
            val nextState = state.makeMove(move) ?: continue

            // The score is calculated from the perspective of state.currentPlayer
            val score = minimax(nextState, 0, state.currentPlayer)

            // Check for better score
            if (score > bestScore) {
                bestScore = score
                bestMove = move
            } else if (score == bestScore) {
                // Apply tie-breaking logic
                if (bestMove == null) {
                    bestMove = move
                } else {
                    // Check if 'move' has higher priority than 'bestMove'
                    val movePriority = tieBreakerOrder.indexOf(move)
                    val bestMovePriority = tieBreakerOrder.indexOf(bestMove)

                    if (movePriority < bestMovePriority) {
                        bestMove = move
                    }
                }
            }
        }

        return bestMove
    }

    /**
     * Recursive minimax function.
     * @param state The current game state.
     * @param depth The current depth of the search tree.
     * @param rootPlayer The player whose perspective the score is calculated from (the player whose bestMove we are finding).
     * @return The calculated score for the current state from the perspective of rootPlayer.
     */
    private fun minimax(state: GameState, depth: Int, rootPlayer: Player): Int {
        if (state.isOver) {
            return when {
                state.winner == rootPlayer -> WIN_SCORE - depth // rootPlayer wins
                state.winner == rootPlayer.opponent -> depth - WIN_SCORE // rootPlayer loses
                else -> DRAW_SCORE // Draw
            }
        }

        val possibleMoves = state.board.emptyPositions()
        val currentPlayer = state.currentPlayer

        if (currentPlayer == rootPlayer) {
            // Maximizing player (rootPlayer)
            var maxEval = Int.MIN_VALUE
            for (move in possibleMoves) {
                val nextState = state.makeMove(move) ?: continue
                val evaluation = minimax(nextState, depth + 1, rootPlayer)
                maxEval = maxOf(maxEval, evaluation)
            }
            return maxEval
        } else {
            // Minimizing player (rootPlayer.opponent)
            var minEval = Int.MAX_VALUE
            for (move in possibleMoves) {
                val nextState = state.makeMove(move) ?: continue
                val evaluation = minimax(nextState, depth + 1, rootPlayer)
                minEval = minOf(minEval, evaluation)
            }
            return minEval
        }
    }
}