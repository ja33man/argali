package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * The AI plays whatever [GameState.currentPlayer] is at the moment [bestMove] is
 * called, so it can be reused for either X or O. It is stateless and safe to
 * reuse across calls.
 *
 * Scoring: a win scored at [depth] is worth `10 - depth` (faster wins are better),
 * a loss is worth `depth - 10` (slower losses are better), and a draw is 0.
 * Among moves with equal scores the tie-break prefers the center, then the
 * corners (0, 2, 6, 8), then the edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * Returns the best move for [state.currentPlayer], or null when the game is
     * already over ([state.isOver]).
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val empty = state.board.emptyPositions()
        val player = state.currentPlayer
        val opponent = player.opponent

        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null

        for (pos in empty) {
            val next = state.makeMove(pos) ?: continue
            val score = minimax(next, depth = 1, player = player, opponent = opponent)
            if (score > bestScore) {
                bestScore = score
                bestMove = pos
            }
        }

        // Apply the tie-break: among equal scores prefer center, then corners,
        // then edges.
        if (bestMove != null) {
            val ranked = empty.sortedWith(
                compareByDescending<Position> { PRIORITY[it.index] }
                    .thenBy { it.index }
            )
            bestMove = ranked.first()
        }

        return bestMove
    }

    /**
     * Minimax evaluation from [state]'s perspective. Returns the score of the
     * best line available to [player]; [depth] is the ply count from the current
     * state (1 for the first recursive call).
     */
    private fun minimax(state: GameState, depth: Int, player: Player, opponent: Player): Double {
        val winner = state.winner
        if (winner == player) {
            return 10.0 - depth
        }
        if (winner == opponent) {
            return depth - 10.0
        }
        if (state.isDraw) {
            return 0.0
        }

        val empty = state.board.emptyPositions()
        var best = Double.NEGATIVE_INFINITY
        for (pos in empty) {
            val next = state.makeMove(pos) ?: continue
            val child = minimax(next, depth + 1, player, opponent)
            if (child > best) {
                best = child
            }
        }
        return best
    }

    companion object {
        /** Move-priority for tie-breaks: center 4 = 0, edges = 1, everything else = 2. */
        val PRIORITY = intArrayOf(2, 1, 2, 1, 0, 1, 2, 1, 2)
    }
}
