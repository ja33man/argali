package com.example.tictactoe

/**
 * Stateless minimax AI for tic-tac-toe.
 *
 * [bestMove] returns the best move for [GameState.currentPlayer], or null when the
 * game is already over. Scoring: a win scores 10 - depth (faster wins are better),
 * a loss scores depth - 10 (slower losses are better), and a draw scores 0. Among
 * equal scores the move with the highest priority wins; priority is center (4), then
 * corners (0, 2, 6, 8), then edges (1, 3, 5, 7). Because [emptyPositions] returns
 * cells in ascending index order the tie-break naturally prefers the center, then
 * corners, then edges.
 */
class MinimaxAI {

    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }
        var bestPosition: Position? = null
        var bestScore = Int.MIN_VALUE

        for (position in state.board.emptyPositions()) {
            val score = evaluate(state, position) + tiebreakPriority(position.index)
            if (score > bestScore) {
                bestScore = score
                bestPosition = position
            }
        }
        return bestPosition
    }

    /**
     * Depth-first minimax over the full game tree. [state] is the receiver of
     * [bestMove] (whose turn it is). [position] is the move the current player
     * just made to reach [nextState], used only to know whose win is good.
     *
     * Returns the value for the player to move at [state]: a win for that player
     * scores 10 - depth, a loss scores depth - 10, and a draw scores 0.
     */
    private fun evaluate(state: GameState, position: Position): Int {
        val nextState = state.makeMove(position) ?: return 0
        val winner = nextState.board.winner()
        val depth = depthOf(state)

        if (winner != null) {
            return if (winner == state.currentPlayer) 10 - depth else depth - 10
        }

        val moves = nextState.board.emptyPositions()
        if (moves.isEmpty()) {
            // Draw.
            return 0
        }

        val best = moves.minOf { move -> evaluate(nextState, move) }
        return best
    }

    private fun depthOf(state: GameState): Int =
        state.board.cells.count { it != null }

    private fun tiebreakPriority(index: Int): Int = when (index) {
        4 -> 3
        0, 2, 6, 8 -> 2
        1, 3, 5, 7 -> 1
        else -> 0
    }
}
