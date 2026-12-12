package com.example.tictactoe

import kotlin.math.max
import kotlin.math.min

class MinimaxAI {

    /**
     * Calculates the score for a given GameState from the perspective of the maximizing player (O).
     * Score: win = 10 - depth, loss = depth - 10, draw = 0.
     * Depth is the number of moves made so far (or remaining, depending on convention; here, we use moves made).
     * Since we are maximizing for O, O winning is high positive, X winning is high negative.
     *
     * @param state The current game state.
     * @param depth The current depth of the search (number of moves made).
     * @return The score.
     */
    private fun evaluate(state: GameState, depth: Int): Double {
        if (state.winner == Player.O) {
            // O wins: higher score for faster wins (smaller depth)
            return 10.0 - depth
        }
        if (state.winner == Player.X) {
            // X wins: lower score for slower losses (larger depth)
            return depth - 10.0
        }
        if (state.isDraw) {
            return 0.0
        }
        // Game is ongoing, score is irrelevant for terminal nodes, but we return 0.0 for non-terminal states
        return 0.0
    }

    /**
     * Finds the best move for the current player using Minimax algorithm.
     *
     * @param state The current game state.
     * @return The best move Position, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) {
            return null // Should be covered by isOver, but for safety
        }

        val currentPlayer = state.currentPlayer
        val opponent = currentPlayer.opponent

        // We need to find the move that maximizes the score for the current player.
        // If currentPlayer is O (Maximizer), we maximize the score.
        // If currentPlayer is X (Minimizer), we minimize the score (which is equivalent to maximizing the negative score).

        var bestScore = if (currentPlayer == Player.O) Double.NEGATIVE_INFINITY else Double.POSITIVE_INFINITY
        var bestMove: Position? = null

        // Tie-breaking priorities: Center (4) > Corners (0, 2, 6, 8) > Edges (1, 3, 5, 7)
        val tieBreakerOrder = listOf(4) + listOf(0, 2, 6, 8) + listOf(1, 3, 5, 7)

        // Iterate through all possible moves and evaluate the resulting state
        for (move in possibleMoves) {
            val nextState = state.makeMove(move) ?: continue

            // The score returned by evaluate is from the perspective of O.
            // If currentPlayer is O, we evaluate the resulting state (where O is the next player's opponent).
            // If currentPlayer is X, we evaluate the resulting state (where O is the next player).
            // We need to evaluate the state *after* the move, from the perspective of the player whose turn it is *next*.

            // Since evaluate() is defined from O's perspective:
            // If currentPlayer is O (Maximizer): We want to maximize evaluate(nextState, depth + 1)
            // If currentPlayer is X (Minimizer): We want to minimize evaluate(nextState, depth + 1)
            
            val score = minimax(nextState, 1, currentPlayer.opponent) // Depth starts at 1 for the next state

            // Check if this move is better than the current best move
            val isBetter = when (currentPlayer) {
                Player.O -> score > bestScore
                Player.X -> score < bestScore
            }

            if (isBetter) {
                bestScore = score
                bestMove = move
            } else if (score == bestScore) {
                // Tie-breaking logic
                if (bestMove == null) {
                    // Should not happen if isBetter check is correct, but for safety
                    bestMove = move
                } else {
                    // Compare current move against the existing bestMove based on tie-breaker rules
                    val currentMovePriority = tieBreakerOrder.indexOf(move.index)
                    val bestMovePriority = tieBreakerOrder.indexOf(bestMove!!.index)

                    // Lower index in tieBreakerOrder means higher priority (better move)
                    if (currentMovePriority < bestMovePriority) {
                        bestMove = move
                    }
                }
            }
        }

        return bestMove
    }

    /**
     * Minimax recursive function.
     * @param state The current game state.
     * @param depth The current depth of the search (number of moves made so far).
     * @param maximizingPlayer The player whose turn it is in this recursive call (used to determine if we maximize or minimize).
     * @return The score from the perspective of Player.O.
     */
    private fun minimax(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        if (state.isOver) {
            return evaluate(state, depth)
        }

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) {
            return evaluate(state, depth) // Draw
        }

        if (maximizingPlayer == Player.O) {
            // Maximizer (O)
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move) ?: continue
                val eval = minimax(nextState, depth + 1, Player.X)
                maxEval = max(maxEval, eval)
            }
            return maxEval
        } else {
            // Minimizer (X)
            var minEval = Double.POSITIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move) ?: continue
                val eval = minimax(nextState, depth + 1, Player.O)
                minEval = min(minEval, eval)
            }
            return minEval
        }
    }
}