package com.example.tictactoe

// Assuming GameState, Board, Position, Player are available in the package scope.

class MinimaxAI {

    // Helper function to determine the score of a terminal state
    private fun evaluate(state: GameState, depth: Int): Int {
        return when {
            state.winner == Player.O -> 10 - depth // O is the AI, so O winning is a high score
            state.winner == Player.X -> depth - 10 // X winning is a low score (loss for O)
            state.isDraw -> 0 // Draw
            else -> 0 // Should not happen if called on a terminal state
        }
    }

    // Tie-breaker priority: Center (4) > Corners (0, 2, 6, 8) > Edges (1, 3, 5, 7)
    private fun getMovePriority(position: Position): Int {
        return when (position.index) {
            4 -> 3 // Center (Highest priority)
            0, 2, 6, 8 -> 2 // Corners
            1, 3, 5, 7 -> 1 // Edges (Lowest priority)
            else -> 0 // Should not happen
        }
    }

    /**
     * Finds the best move for the current player using Minimax with Alpha-Beta Pruning.
     * The AI (O) aims to maximize the score.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) return null

        // Store potential moves along with their resulting scores and priorities
        val moveScores = mutableListOf<Pair<Int, Position>>()

        for (move in possibleMoves) {
            val nextState = state.makeMove(move) ?: continue

            // Minimax evaluates the state from the perspective of the *next* player.
            // Since we are finding O's best move, we call minimax, and the result will be O's score.
            val score = minimax(nextState, 0, Int.MIN_VALUE, Int.MAX_VALUE)

            // Store score and move.
            moveScores.add(Pair(score, move))
        }

        if (moveScores.isEmpty()) return null

        // Find the best move based on score, then tie-breaker
        var currentBestScore = if (state.currentPlayer == Player.O) Int.MIN_VALUE else Int.MAX_VALUE
        var currentBestMove: Position? = null

        for ((score, move) in moveScores) {
            val priority = getMovePriority(move)

            if (state.currentPlayer == Player.O) { // AI is O, maximizing
                if (score > currentBestScore) {
                    currentBestScore = score
                    currentBestMove = move
                } else if (score == currentBestScore) {
                    // Tie-breaker: higher priority wins
                    val currentPriority = getMovePriority(currentBestMove ?: move)
                    if (priority > currentPriority) {
                        currentBestMove = move
                    }
                }
            } else { // AI is X (Minimizing)
                if (score < currentBestScore) {
                    currentBestScore = score
                    currentBestMove = move
                } else if (score == currentBestScore) {
                    // Tie-breaker: higher priority wins (for minimizing, we prefer the move that leads to the 'least bad' outcome, which is defined by priority)
                    val currentPriority = getMovePriority(currentBestMove ?: move)
                    if (priority > currentPriority) {
                        currentBestMove = move
                    }
                }
            }
        }

        return currentBestMove
    }

    /**
     * Minimax recursive function with Alpha-Beta Pruning.
     * Score interpretation:
     * If maximizing player (O) wins: Score > 0
     * If minimizing player (X) wins: Score < 0
     * Draw: Score = 0
     *
     * @param state The current game state.
     * @param depth The current depth of the search tree.
     * @param alpha The best value found so far for the maximizing player.
     * @param beta The best value found so far for the minimizing player.
     * @return The evaluated score for the current state.
     */
    private fun minimax(state: GameState, depth: Int, alpha: Int, beta: Int): Int {
        if (state.isOver) {
            return evaluate(state, depth)
        }

        val currentPlayer = state.currentPlayer

        if (currentPlayer == Player.O) { // Maximizing player (AI)
            var maxEval = Int.MIN_VALUE
            var currentAlpha = alpha // Use local mutable copies for pruning logic
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, currentAlpha, beta)
                maxEval = maxOf(maxEval, eval)
                currentAlpha = maxOf(currentAlpha, eval)
                if (beta <= currentAlpha) break // Beta cut-off
            }
            return maxEval
        } else { // Minimizing player (X)
            var minEval = Int.MAX_VALUE
            var currentBeta = beta // Use local mutable copies for pruning logic
            for (move in state.board.emptyPositions()) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, alpha, currentBeta)
                minEval = minOf(minEval, eval)
                currentBeta = minOf(currentBeta, eval)
                if (currentBeta <= alpha) break // Alpha cut-off
            }
            return minEval
        }
    }
}