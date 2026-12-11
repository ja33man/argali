package com.example.tictactoe

/**
 * Unbeatable computer player for tic-tac-toe.
 *
 * The AI always plays for [GameState.currentPlayer] (X or O), because the
 * human always plays X and the AI is "O", but the contract allows either.
 *
 * It performs a full minimax over the game tree with the scoring
 * win = 10 - depth, loss = depth - 10, draw = 0, so it prefers the fastest
 * wins and the slowest losses. Ties are broken by move priority: the center
 * first, then the corners (0, 2, 6, 8), then the edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * The best move for [state.currentPlayer], or null when [state.isOver].
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        var best: Position? = null
        var bestScore = Int.MIN_VALUE

        for (position in state.board.emptyPositions()) {
            val nextState = state.makeMove(position)
            if (nextState == null) continue

            val score = scoreFromPerspectiveOf(state.currentPlayer, nextState, 1)

            // Higher score wins; ties are broken by priority: the first move
            // seen by emptyPositions() (ascending index) is the best, so equal
            // scores keep the existing best. Iterating ascending therefore yields
            // corner 0 before 2 before 6 before 8, center is highest priority,
            // and edges last.
            if (score > bestScore) {
                bestScore = score
                best = position
            } else if (score == bestScore && best != null && priority(position) < priority(best)) {
                best = position
            }
        }

        return best
    }

    /**
     * Minimax score of [state] from the perspective of [perspectivePlayer]:
     *  - win for perspective = 10 - depth
     *  - loss for perspective = depth - 10
     *  - draw                 = 0
     *
     * [depth] is the number of moves already played at [state] (0 for a fresh
     * board), which grows by 1 on every recursive descent.
     */
    private fun scoreFromPerspectiveOf(
        perspectivePlayer: Player,
        state: GameState,
        depth: Int,
    ): Int {
        val winner = state.winner
        if (winner != null) {
            return if (winner == perspectivePlayer) 10 - depth else depth - 10
        }
        if (state.isDraw) return 0

        var best = Int.MIN_VALUE
        for (position in state.board.emptyPositions()) {
            val next = state.makeMove(position) ?: continue
            val childScore = scoreFromPerspectiveOf(perspectivePlayer, next, depth + 1)
            if (childScore > best) {
                best = childScore
            }
        }
        return best
    }

    /**
     * Priority used only for tie-breaking: center 4 outranks the corners
     * (0, 2, 6, 8), which outrank the edges (1, 3, 5, 7).
     */
    private fun priority(position: Position): Int =
        when (position.index) {
            4 -> 0
            0, 2, 6, 8 -> 1
            else -> 2
        }
}
