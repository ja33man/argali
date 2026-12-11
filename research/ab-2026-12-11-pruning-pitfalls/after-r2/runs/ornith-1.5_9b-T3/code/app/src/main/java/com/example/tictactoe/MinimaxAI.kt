package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * Scoring for the player to move ([state.currentPlayer]):
 *  - winning at [depth] scores [10 - depth] (prefer faster wins)
 *  - losing at [depth] scores [depth - 10] (prefer slower losses)
 *  - a draw scores 0
 *
 * Among moves with equal scores the tie-break prefers the center (4), then the
 * corners (0, 2, 6, 8), then the edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * The best move for [state.currentPlayer], or null when [state.isOver].
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }
        val priority = positionPriority()
        var bestPosition: Position? = null
        var bestScore = Double.NEGATIVE_INFINITY

        val emptyPositions = state.board.emptyPositions()
        for (position in emptyPositions) {
            val child = state.makeMove(position) ?: continue
            val score = -minimax(child, state.currentPlayer)
            if (score > bestScore) {
                bestScore = score
                bestPosition = position
            } else if (score == bestScore && bestPosition != null && priority[position.index] < priority[bestPosition!!.index]) {
                bestPosition = position
            }
        }
        return bestPosition
    }

    /**
     * Minimax value for [player] to move: the best score [player] can guarantee.
     */
    private fun minimax(state: GameState, player: Player): Double {
        if (state.isOver) {
            val winner = state.winner
            if (winner == null) {
                return 0.0 // draw
            }
            return if (winner == player) {
                10.0 - depth(state)
            } else {
                depth(state) - 10.0
            }
        }

        val moves = state.board.emptyPositions()
        var best = Double.NEGATIVE_INFINITY
        for (position in moves) {
            val child = state.makeMove(position) ?: continue
            val score = -minimax(child, player.opponent)
            if (score > best) {
                best = score
            }
        }
        return best
    }

    /**
     * Depth of the current state: number of moves already played (0 for a fresh
     * board, 1 after the first move, and so on).
     */
    private fun depth(state: GameState): Int = state.board.cells.count { it == null }

    /**
     * Lower index means higher priority: center first, then corners 0, 2, 6, 8,
     * then edges 1, 3, 5, 7.
     */
    private fun positionPriority(): Map<Int, Int> = mapOf(
        4 to 0,
        0 to 1,
        2 to 1,
        6 to 1,
        8 to 1,
        1 to 2,
        3 to 2,
        5 to 2,
        7 to 2,
    )
}
