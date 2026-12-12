package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * The AI plays whatever [GameState.currentPlayer] is at the moment [bestMove] is
 * called, so it can be used for either X or O. It is stateless and safe to reuse.
 *
 * Scoring (from the minimax_ai contract):
 *  - a win scored at [depth] returns `10 - depth` (faster wins are better),
 *  - a loss scored at [depth] returns `depth - 10` (slower losses are better),
 *  - a draw returns `0`.
 *
 * Among moves with equal scores the tie-break prefers the center (4), then the
 * corners (0, 2, 6, 8), then the edges (1, 3, 5, 7).
 */
class MinimaxAI {

    private companion object {
        // Tie-break priority for a single position: lower value sorts first.
        // center (4) < corners (0, 2, 6, 8) < edges (1, 3, 5, 7).
        private fun priorityOf(position: Position): Int = when (position.index) {
            4 -> 0
            0, 2, 6, 8 -> 1
            else -> 2 // 1, 3, 5, 7
        }
    }

    /**
     * Returns the best move for [state.currentPlayer], or null when the game is
     * already over ([state.isOver]).
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val empty = state.board.emptyPositions()
        // Deterministic evaluation order: center, then corners, then edges.
        val ordered = empty.sortedWith(compareBy({ priorityOf(it) }, { it.index }))

        var best: Position? = null
        var bestScore = Int.MIN_VALUE

        for (move in ordered) {
            val next = state.makeMove(move) ?: continue
            val score = minimax(next, state.currentPlayer, 1)
            if (score > bestScore) {
                bestScore = score
                best = move
            }
        }
        return best
    }

    /**
     * Minimax from [state] for the player whose turn it is ([player]).
     * Returns the best score for that player over the whole game tree.
     */
    private fun minimax(state: GameState, player: Player, depth: Int): Int {
        val winner = state.winner
        if (winner != null) {
            return if (winner == player) 10 - depth else depth - 10
        }
        if (state.board.isFull()) {
            return 0 // draw
        }

        val moves = state.board.emptyPositions()
        var best = Int.MIN_VALUE
        for (move in moves) {
            val next = state.makeMove(move) ?: continue
            val score = minimax(next, player, depth + 1)
            if (score > best) {
                best = score
            }
        }
        return best
    }
}
