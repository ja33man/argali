package com.example.tictactoe

/**
 * Unbeatable computer player using full minimax over the game tree.
 *
 * Scoring: win = 10 - depth, loss = depth - 10, draw = 0. This prefers faster
 * wins and slower losses. Among equal scores the move is chosen by a fixed
 * priority: center (4), then corners (0, 2, 6, 8), then edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * The best move for [state].currentPlayer, or null when [state].isOver.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val empty = state.board.emptyPositions()
        val scored = empty.map { pos ->
            val score = evaluate(state, pos)
            ScoredMove(score, pos)
        }

        // Highest score first; ties broken by the fixed priority index
        // (center 4, corners 0/2/6/8, edges 1/3/5/7).
        return scored.minWith(compareByDescending<ScoredMove> { it.score }.thenBy { priorityRank(it.move) }).move
    }

    /**
     * Minimax score for playing [position] from [state].
     */
    private fun evaluate(state: GameState, position: Position): Int {
        val next = state.makeMove(position) ?: return DRAW
        val nextPlayer = next.currentPlayer
        val board = next.board

        if (board.winner() == state.currentPlayer) {
            return WIN - depth(board)
        }
        if (board.winner() == nextPlayer) {
            return depth(board) - WIN
        }
        if (board.isFull()) {
            return DRAW
        }

        val best = MinimaxAI().bestMove(next)
        return if (best == null) DRAW else -evaluate(next, best)
    }

    /**
     * Depth of the board (number of moves played), used to prefer faster wins
     * and slower losses.
     */
    private fun depth(board: Board): Int = board.cells.count { it != null }

    private data class ScoredMove(val score: Int, val move: Position)

    /**
     * Tie-break priority: center 4, then corners 0/2/6/8, then edges 1/3/5/7.
     * Lower rank wins.
     */
    private fun priorityRank(pos: Position): Int = when {
        pos.index == 4 -> 0
        pos.index in listOf(0, 2, 6, 8) -> 1
        else -> 2
    }

    companion object {
        private const val WIN = 10
        private const val DRAW = 0
    }
}
