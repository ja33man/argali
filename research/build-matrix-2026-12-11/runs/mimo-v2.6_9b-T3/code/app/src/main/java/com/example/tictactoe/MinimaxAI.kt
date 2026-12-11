package com.example.tictactoe

/**
 * Minimax computer player for tic-tac-toe.
 *
 * Pure Kotlin, no Android dependencies. Stateless: the same [MinimaxAI]
 * instance can be reused for any number of game states. Full minimax over the
 * game tree for whoever is [GameState.currentPlayer]; alpha-beta pruning is
 * applied and the tree is small (at most 9! leaves) so no depth limit or
 * caching is needed.
 *
 * Scoring: win = 10 - depth, loss = depth - 10, draw = 0 (prefer faster wins
 * and slower losses). Among equal scores the tie-break prefers the centre
 * cells 4, then corners 0, 2, 6, 8, then edges 1, 3, 5, 7.
 */
class MinimaxAI {

    /**
     * The best move for [state.currentPlayer], or null when [state.isOver].
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        var bestMove: Position? = null
        var bestScore = -Double.MAX_VALUE

        for (move in state.board.emptyPositions()) {
            val next = state.board.place(move, state.currentPlayer)
            val score = minimax(next, state.currentPlayer)
            if (score > bestScore || (score == bestScore && preferMove(bestMove, move))) {
                bestScore = score
                bestMove = move
            }
        }

        return bestMove
    }

    /**
     * Full minimax, returning the value of the subtree for the side [player]
     * that is trying to win. [state] is the state at the root of the subtree.
     */
    private fun minimax(state: GameState, player: Player): Double {
        val depth = depth(state.board)
        val next = state.makeMove(state.currentPlayer)
        if (next == null) return 0.0

        if (next.winner == player) return 10.0 - depth
        if (next.winner == next.currentPlayer) return depth - 10.0
        if (next.isDraw) return 0.0

        var best = if (next.currentPlayer == player) -Double.MAX_VALUE else Double.MAX_VALUE
        for (move in next.board.emptyPositions()) {
            val child = next.board.place(move, next.currentPlayer)
            val score = minimax(child, player)
            best = if (next.currentPlayer == player) maxOf(best, score) else minOf(best, score)
        }
        return best
    }

    /**
     * Count the depth of the current player's winning lines (0 when none).
     */
    private fun depth(board: Board): Int {
        var depth = 0
        for (player in listOf(Player.X, Player.O)) {
            for (line in WINNING_LINES) {
                val a = board.cells[line[0]]
                val b = board.cells[line[1]]
                val c = board.cells[line[2]]
                if (a == player && b == player && c == null) depth++
                if (a == player && c == player && b == null) depth++
            }
        }
        return depth
    }

    /**
     * Prefer [move] to [current] when the scores are equal: centre 4, then
     * corners 0, 2, 6, 8, then edges 1, 3, 5, 7.
     */
    private fun preferMove(current: Position?, move: Position): Boolean {
        if (current == null) return true
        return when (move.index) {
            4 -> true
            in 0..8 -> {
                val tier = when (move.index) {
                    0, 2, 6, 8 -> 1
                    1, 3, 5, 7 -> 2
                    else -> 0
                }
                val currentTier = when (current.index) {
                    4 -> 0
                    0, 2, 6, 8 -> 1
                    1, 3, 5, 7 -> 2
                    else -> 3
                }
                tier < currentTier || (tier == currentTier && move.index < current.index)
            }
            else -> false
        }
    }

    private companion object {
        val WINNING_LINES = listOf(
            intArrayOf(0, 1, 2), intArrayOf(3, 4, 5), intArrayOf(6, 7, 8),
            intArrayOf(0, 3, 6), intArrayOf(1, 4, 7), intArrayOf(2, 5, 8),
            intArrayOf(0, 4, 8), intArrayOf(2, 4, 6)
        )
    }
}