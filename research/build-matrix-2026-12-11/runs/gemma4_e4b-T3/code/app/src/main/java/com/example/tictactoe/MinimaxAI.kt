package com.example.tictactoe

import java.util.Comparator

class MinimaxAI {

    companion object {
        // Defines priority for tie-breaking: Lower value means higher preference.
        // 1: Center (4), 2: Corners (0, 2, 6, 8), 3: Edges (1, 3, 5, 7)
        val movePriorities = mapOf(
            0 to 2, 1 to 3, 2 to 2, 3 to 3, 4 to 1, 5 to 3, 6 to 2, 7 to 3, 8 to 2
        )
    }

    /**
     * Determines the best move for the current player in the given game state using Minimax.
     * Scores: Win = 10 - depth, Loss = depth - 10, Draw = 0.
     * Tie-breaking: Center (4) > Corners (0, 2, 6, 8) > Edges (1, 3, 5, 7).
     * @return The best Position, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val currentPlayer = state.currentPlayer
        val emptyPositions = state.board.emptyPositions()

        if (emptyPositions.isEmpty()) {
            return null // Should be caught by isOver, but as a safeguard
        }

        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null

        // We iterate through all possible moves, calculate the resulting score via minimax,
        // and keep track of the move that yields the best score according to priority rules.
        for (position in emptyPositions) {
            val nextState = state.makeMove(position)!!
            
            // Score is relative to the starting player (currentPlayer)
            // We use depth 0 for the initial call to bestMove.
            val score = minimax(nextState, currentPlayer, 1) 

            val currentScore = score
            
            if (currentScore > bestScore) {
                bestScore = currentScore
                bestMove = position
            } else if (currentScore == bestScore) {
                // Apply tie-breaking logic if scores are equal
                if (bestMove == null) {
                    // Should not happen if bestScore was updated, but for safety
                    bestMove = position
                } else {
                    val currentPriority = movePriorities[position.index] ?: Int.MAX_VALUE
                    val bestPriority = movePriorities[bestMove!!.index] ?: Int.MAX_VALUE
                    
                    // Prefer lower priority number (higher preference)
                    if (currentPriority < bestPriority) {
                        bestMove = position
                    }
                }
            }
        }
        return bestMove
    }

    /**
     * Minimax recursive function.
     * @param state The current game state.
     * @param maximizingPlayer The player whose perspective we are maximizing for (the player who started the search).
     * @param depth Current search depth (starting from 1 after the initial move).
     * @return The score from the perspective of the maximizingPlayer.
     */
    private fun minimax(state: GameState, maximizingPlayer: Player, depth: Int): Double {
        if (state.isOver) {
            val winner = state.winner
            if (winner == null) {
                // Draw
                return 0.0
            }
            
            // Check if the winner is the maximizing player or their opponent
            if (winner == maximizingPlayer) {
                // Win for maximizing player: 10 - depth
                return 10.0 - depth
            } else {
                // Loss for maximizing player: depth - 10 (negative score)
                return depth - 10.0
            }
        }

        val currentPlayer = state.currentPlayer
        val emptyPositions = state.board.emptyPositions()

        if (currentPlayer == maximizingPlayer) {
            // Maximizing player's turn
            var maxEval = Double.NEGATIVE_INFINITY
            for (position in emptyPositions) {
                val nextState = state.makeMove(position)!!
                val eval = minimax(nextState, maximizingPlayer, depth + 1)
                maxEval = kotlin.math.max(maxEval, eval)
            }
            return maxEval
        } else {
            // Minimizing player's turn (opponent)
            var minEval = Double.POSITIVE_INFINITY
            for (position in emptyPositions) {
                val nextState = state.makeMove(position)!!
                val eval = minimax(nextState, maximizingPlayer, depth + 1)
                minEval = kotlin.math.min(minEval, eval)
            }
            return minEval
        }
    }
}