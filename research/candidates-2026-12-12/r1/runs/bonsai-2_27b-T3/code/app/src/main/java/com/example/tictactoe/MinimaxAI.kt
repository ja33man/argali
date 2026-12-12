package com.example.tictactoe

/**
 * Unbeatable tic-tac-toe computer player.
 *
 * Stateless and safe to reuse. [bestMove] performs a full minimax search over
 * the game tree for [GameState.currentPlayer], scoring wins as 10 - depth,
 * losses as depth - 10 and draws as 0 (so faster wins and slower losses are
 * preferred). Among equal scores the center (4) is preferred, then corners
 * (0, 2, 6, 8), then edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * The best move for [state].currentPlayer, or null when [state].isOver.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        var bestScore: Int? = null
        var bestMove: Position? = null

        for (position in state.board.emptyPositions()) {
            val next = state.makeMove(position) ?: continue
            val score = minimax(next, depth = 1)
            if (bestScore == null || score > bestScore ||
                (score == bestScore && tieBreak(position) < tieBreak(bestMove!!))) {
                bestScore = score
                bestMove = position
            }
        }

        return bestMove
    }

    /**
     * Minimax value of [state] from the perspective of [state].currentPlayer.
     * Positive values are wins for the player to move, negative are losses.
     */
    private fun minimax(state: GameState, depth: Int): Int {
        val winner = state.winner
        if (winner != null) {
            return if (winner == state.currentPlayer) {
                10 - depth
            } else {
                depth - 10
            }
        }

        if (state.isDraw) {
            return 0
        }

        var best: Int? = null
        for (position in state.board.emptyPositions()) {
            val next = state.makeMove(position) ?: continue
            val score = minimax(next, depth + 1)
            if (best == null || score > best) {
                best = score
            }
        }

        return best ?: 0
    }

    /**
     * Tie-break priority: lower is better. Center first, then corners, then edges.
     */
    private fun tieBreak(position: Position): Int {
        return when (position.index) {
            4 -> 0
            0, 2, 6, 8 -> 1
            else -> 2
        }
    }
}
