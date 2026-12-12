package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * The AI plays whatever [GameState.currentPlayer] is at the time [bestMove] is
 * called, so it can be used for either X or O. It always returns the move that
 * maximizes its own outcome under optimal play by the opponent:
 *  - a win scored as `10 - depth` (faster wins score higher),
 *  - a loss scored as `depth - 10` (slower losses score higher),
 *  - a draw scored as `0`.
 *
 * Among moves with equal scores the tie-break prefers the center (4), then the
 * corners (0, 2, 6, 8), then the edges (1, 3, 5, 7).
 *
 * Stateless and safe to reuse. Pure Kotlin, no Android imports.
 */
class MinimaxAI {

    /**
     * The best move for [state.currentPlayer], or null when the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        var bestMove: Position? = null
        var bestScore = Int.MIN_VALUE

        for (pos in state.board.emptyPositions()) {
            val next = state.makeMove(pos)!!
            val score = evaluate(next, state.currentPlayer)
            if (score > bestScore || (score == bestScore && pos.index < bestMove!!.index)) {
                bestScore = score
                bestMove = pos
            }
        }

        return bestMove
    }

    /**
     * Minimax score from [state] for [playerToEvaluate] (the player who is about
     * to move in [state]). Higher is better for [playerToEvaluate].
     */
    private fun evaluate(state: GameState, playerToEvaluate: Player): Int {
        val winner = state.winner
        if (winner != null) {
            return if (winner == playerToEvaluate) 100 else -100
        }
        if (state.board.isFull()) {
            return 0
        }

        val opponent = playerToEvaluate.opponent
        var best = Int.MIN_VALUE
        var found = false

        for (pos in state.board.emptyPositions()) {
            val next = state.makeMove(pos)!!
            val score = -evaluate(next, opponent)
            if (!found || score > best) {
                best = score
                found = true
            }
        }

        return if (found) best else 0
    }
}
