package com.example.tictactoe

// Assuming GameState, Board, Position, Player are available in the package scope.

class MinimaxAI {

    /**
     * Finds the best move for the currentPlayer in the given GameState using Minimax.
     * @param state The current game state.
     * @return The best move Position, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val currentPlayer = state.currentPlayer
        
        // Initialize best score based on whose turn it is
        var bestScore = if (currentPlayer == Player.X) Int.MIN_VALUE else Int.MAX_VALUE
        var bestMove: Position? = null

        // Tie-breaking order: Center (4), Corners (0, 2, 6, 8), Edges (1, 3, 5, 7)
        val preferredOrder = mutableListOf<Position>()
        // Center
        preferredOrder.add(Position(4))
        // Corners (0, 2, 6, 8)
        preferredOrder.add(Position(0))
        preferredOrder.add(Position(2))
        preferredOrder.add(Position(6))
        preferredOrder.add(Position(8))
        // Edges (1, 3, 5, 7)
        preferredOrder.add(Position(1))
        preferredOrder.add(Position(3))
        preferredOrder.add(Position(5))
        preferredOrder.add(Position(7))

        // Filter to only include available moves
        val availableMoves = state.board.emptyPositions()
        val orderedMoves = preferredOrder.filter { availableMoves.contains(it) }

        for (move in orderedMoves) {
            val nextState = state.makeMove(move)!!
            
            // The score returned by minimax(nextState, ...) is the score for nextState.currentPlayer (the opponent).
            // We call minimax on the next state, where the opponent is the current player for that state.
            val score = minimax(nextState, 1, currentPlayer.opponent)

            // Update best move based on score and tie-breaking (handled by iteration order)
            if (currentPlayer == Player.X) { // Maximizing player (X)
                if (score > bestScore) {
                    bestScore = score
                    bestMove = move
                }
            } else { // Minimizing player (O)
                if (score < bestScore) {
                    bestScore = score
                    bestMove = move
                }
            }
        }

        return bestMove
    }

    /**
     * Minimax recursive function.
     * Returns the score achievable from this state from the perspective of the player whose turn it is (currentPlayer).
     * Score: win = 10 - depth, loss = depth - 10, draw = 0.
     */
    private fun minimax(state: GameState, depth: Int, currentPlayer: Player): Int {
        if (state.isOver) {
            return when {
                state.winner == currentPlayer -> 10 - depth // Win for current player
                state.winner == currentPlayer.opponent -> depth - 10 // Loss for current player
                else -> 0 // Draw
            }
        }

        val possibleMoves = state.board.emptyPositions()
        val opponent = currentPlayer.opponent

        if (currentPlayer == Player.X) { // Maximizing player (X)
            var maxEval = Int.MIN_VALUE
            
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                // Score returned is relative to the next player (O), so we negate it to get score for X.
                // Wait, if we pass the opponent, minimax will calculate the score for the opponent.
                // If O minimizes, we want the lowest score for O, which means the highest score for X.
                // We must calculate the score for X from the next state.
                val eval = minimax(nextState, depth + 1, opponent)
                
                // Since the score is relative to the player whose turn it is (O), 
                // and X wants to maximize, we must negate the result if we want the score to be relative to X.
                // However, if we stick to the contract: score is relative to currentPlayer.
                // If X moves to state S', O plays next. minimax(S', O) returns score for O.
                // If O wins from S', score is 10 - (depth+1). For X, this is a loss: -(10 - (depth+1)) = depth+1 - 10.
                // If O loses from S', score is (depth+1) - 10. For X, this is a win: 10 - (depth+1).
                
                // Let's stick to the standard minimax where the score is always relative to the initial maximizing player (X).
                // But the contract says: "Score: win = 10 - depth, loss = depth - 10, draw = 0." 
                // This implies the score is relative to the player whose turn it is *at the terminal node*.
                
                // Reverting to the structure where minimax returns score for the player whose turn it is:
                // If X moves to S', O plays. minimax(S', O) returns score for O.
                // If O wins from S', score is 10 - (depth+1). X sees this as a loss: -(10 - (depth+1)) = depth+1 - 10.
                // If O loses from S', score is (depth+1) - 10. X sees this as a win: 10 - (depth+1).
                
                val scoreForX = -eval
                maxEval = maxOf(maxEval, scoreForX)
            }
            return maxEval
        } else { // Minimizing player (O)
            var minEval = Int.MAX_VALUE

            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                // minimax(nextState, depth + 1, X) returns score for X.
                // O wants to minimize X's score.
                val scoreForO = -minimax(nextState, depth + 1, opponent)
                minEval = minOf(minEval, scoreForO)
            }
            return minEval
        }
    }
}