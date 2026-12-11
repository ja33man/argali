package com.example.tictactoe

/**
 * Implements the Minimax AI for Tic-Tac-Toe.
 * This AI is stateless and designed to be reusable.
 */
class MinimaxAI {

    private val corners = setOf(Position(0), Position(2), Position(6), Position(8))
    private val edges = setOf(Position(1), Position(3), Position(5), Position(7))
    private val center = Position(4)

    /**
     * Determines the best move for the current player based on minimax search.
     *
     * @param state The current GameState.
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

        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null

        // We need to iterate through all moves and find the one leading to the highest score.
        // Tie-breaking logic must be applied during selection.

        // Store potential moves and their scores to apply tie-breaking later
        val evaluatedMoves = mutableListOf<Pair<Double, Position>>()

        for (move in possibleMoves) {
            val nextState = state.makeMove(move)
            if (nextState == null) continue // Should not happen if emptyPositions is correct

            // Evaluate the resulting state from the perspective of the current player
            // The minimax function will return the score for the *current* player in this state.
            val score = minimax(nextState, 0, state.currentPlayer.opponent)

            // We need to adjust the score based on who the AI is playing as.
            // The standard minimax helper below returns the score for the player *whose turn it is*
            // *after* the move, relative to the original player's perspective.
            // To simplify, let's adjust the minimax helper to return the evaluation for the initial player.

            // Recalculating the score using a dedicated helper that evaluates from the root player's perspective.
            val evaluationScore = evaluateState(nextState, state.currentPlayer, 1)
            evaluatedMoves.add(Pair(evaluationScore, move))
        }

        // Apply tie-breaking logic to select the best move
        if (evaluatedMoves.isEmpty()) return null

        val sortedMoves = evaluatedMoves.sortedWith(compareByDescending<Pair<Double, Position>> { it.first }
            // If scores are equal, apply tie-breaking rules
            .thenByDescending { move -> getMovePriority(move.second) })

        return sortedMoves.first().second
    }

    /**
     * Heuristic scoring function used by minimax.
     * Scores are relative to the original maximizing player (state.currentPlayer).
     * Win = 10 - depth, Loss = depth - 10, Draw = 0.
     * Depth here is the number of moves made *from the root*.
     * Since minimax is called on the *next* state, depth is 1 for the first level call.
     *
     * We adjust the score returned by minimax to be relative to the initial player (the one whose turn it was in state).
     *
     * Minimax implementation:
     * If maximizing player (AI) is 'O' and maximizing the score:
     * - Win for 'O' (AI): +10 - depth
     * - Loss for 'O' (AI): - (depth - 10) = 10 - depth
     * - Draw: 0
     *
     * If minimizing player (Opponent) is 'X' and minimizing the score:
     * - Win for 'X' (Opponent): +10 - depth (This is a loss for AI)
     * - Loss for 'X' (Opponent): - (depth - 10) = 10 - depth (This is a win for AI)
     * - Draw: 0
     */
    private fun minimax(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        // 1. Check terminal states
        if (state.winner != null) {
            val winner = state.winner!!
            val score = if (winner == maximizingPlayer) {
                10 - depth // Win
            } else {
                depth - 10 // Loss
            }
            return score
        }
        if (state.isDraw) {
            return 0.0 // Draw
        }

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) {
            return 0.0 // Should be covered by isDraw, but safety check
        }

        // 2. Recursive step
        if (maximizingPlayer == state.currentPlayer) {
            // Maximizer (AI's side of the tree traversal)
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, maximizingPlayer)
                maxEval = Math.max(maxEval, eval)
            }
            return maxEval
        } else {
            // Minimizer (Opponent's side of the tree traversal)
            var minEval = Double.POSITIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                val eval = minimax(nextState, depth + 1, maximizingPlayer)
                minEval = Math.min(minEval, eval)
            }
            return minEval
        }
    }

    /**
     * Wrapper around minimax to get the score relative to the player who made the initial move
     * (state.currentPlayer in the calling context of bestMove).
     * Since bestMove calls minimax on the *next* state, we pass the opponent as the
     * maximizing player for the first level of minimax evaluation, and the depth starts at 1.
     *
     * However, the requirement is: Score: win = 10 - depth, loss = depth - 10, draw = 0.
     * If we look at the state *after* X moves, O is playing. O wants to maximize.
     * The score returned by minimax *should* represent the score for the player whose turn it *was* in the original state.
     *
     * Let's simplify: If the AI is 'O' and the initial state has 'O' to move, it maximizes.
     * If the AI is 'X' and the initial state has 'X' to move, it maximizes.
     *
     * The `bestMove` method handles `state.currentPlayer`. If AI is O, and state.currentPlayer is O, AI maximizes.
     *
     * If we call minimax(nextState, 1, AI_PLAYER), then `nextState.currentPlayer` is the opponent.
     * If AI is O, `nextState.currentPlayer` is X (minimizing player).
     *
     * Let's use the standard minimax template where the *root* player (AI) is always the maximizing player.
     */
    private fun evaluateState(state: GameState, initialPlayer: Player, depth: Int): Double {
        // If the AI is playing as the initialPlayer (e.g., O when state.currentPlayer=O, or X when state.currentPlayer=X)
        // we evaluate from the AI's perspective.
        
        // Check terminal state first
        if (state.winner != null) {
            val winner = state.winner!!
            return if (winner == initialPlayer) {
                10.0 - depth // Win for AI
            } else {
                depth - 10.0 // Loss for AI
            }
        }
        if (state.isDraw) {
            return 0.0 // Draw
        }

        val possibleMoves = state.board.emptyPositions()
        if (possibleMoves.isEmpty()) {
            return 0.0
        }

        if (state.currentPlayer == initialPlayer) {
            // Maximizer (AI)
            var maxEval = Double.NEGATIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                val eval = evaluateState(nextState, initialPlayer, depth + 1)
                maxEval = Math.max(maxEval, eval)
            }
            return maxEval
        } else {
            // Minimizer (Opponent)
            var minEval = Double.POSITIVE_INFINITY
            for (move in possibleMoves) {
                val nextState = state.makeMove(move)!!
                val eval = evaluateState(nextState, initialPlayer, depth + 1)
                minEval = Math.min(minEval, eval)
            }
            return minEval
        }
    }

    /**
     * Returns a priority score for tie-breaking, higher is better.
     * Priority order: Center (4) > Corners (0, 2, 6, 8) > Edges (1, 3, 5, 7).
     */
    private fun getMovePriority(position: Position): Int {
        if (position == center) return 3 // Highest
        if (corners.contains(position)) return 2
        if (edges.contains(position)) return 1 // Lowest positive priority
        return 0 // Should not happen for valid moves
    }
}