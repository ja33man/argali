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
     * @return The best Position to play, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val currentPlayer = state.currentPlayer
        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null

        val possibleMoves = state.board.emptyPositions()

        // Sort moves based on tie-breaking rules before iterating,
        // to ensure the first move encountered that achieves the best score
        // is the one with the highest priority according to the rules.
        val sortedMoves = possibleMoves.sortedBy { move ->
            // Priority: Center (4) > Corners (0, 2, 6, 8) > Edges (1, 3, 5, 7)
            val priority = when (move.index) {
                4 -> 0 // Center (Highest priority)
                0, 2, 6, 8 -> 1 // Corners
                1, 3, 5, 7 -> 2 // Edges (Lowest priority)
                else -> 3 // Should not happen
            }
            // We want to prioritize lower priority numbers (0 < 1 < 2)
            priority
        }

        for (move in sortedMoves) {
            val nextState = state.makeMove(move)!!
            // The score returned by minimax is relative to the currentPlayer (the maximizing player)
            val score = minimax(nextState, 0, currentPlayer)

            // Check if this move is strictly better, or if it's equal but has higher tie-break priority.
            // Since we iterate over sortedMoves, if score == bestScore, the current move
            // has a lower or equal tie-break priority than the current bestMove, so we only update
            // if the score is strictly greater.
            if (score > bestScore) {
                bestScore = score
                bestMove = move
            }
        }

        return bestMove
    }

    /**
     * Minimax recursive function.
     *
     * @param state The current game state.
     * @param depth The current depth of the search tree.
     * @param maximizingPlayer The player whose score we are maximizing for (the player who initiated the search).
     * @return The score from the perspective of the maximizingPlayer.
     */
    private fun minimax(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        if (state.isOver) {
            return evaluate(state, depth, maximizingPlayer)
        }

        val currentPlayer = state.currentPlayer
        if (currentPlayer == maximizingPlayer) {
            // Maximizing player's turn
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, maximizingPlayer)
                maxEval = Math.max(maxEval, eval)
            }
            return maxEval
        } else {
            // Minimizing player's turn
            var minEval = Double.POSITIVE_INFINITY
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, maximizingPlayer)
                minEval = Math.min(minEval, eval)
            }
            return minEval
        }
    }

    /**
     * Evaluates the terminal state based on the contract scoring rules.
     * Score: win = 10 - depth, loss = depth - 10, draw = 0.
     * The score is always relative to the maximizingPlayer (the player who called bestMove).
     */
    private fun evaluate(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        val winner = state.winner
        if (winner == null) {
            // Draw
            return 0.0
        }

        // Win for the maximizing player
        if (winner == maximizingPlayer) {
            return 10.0 - depth
        }
        // Loss for the maximizing player (winner is the opponent)
        else if (winner == maximizingPlayer.opponent) {
            return depth - 10.0
        }
        return 0.0 // Should not be reached
    }
}