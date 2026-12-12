package com.example.tictactoe

/**
 * Unbeatable minimax opponent. Pure Kotlin, no Android dependencies.
 *
 * [bestMove] returns the best move for [GameState.currentPlayer] (or null when
 * [GameState.isOver]). Win scores are 10 - depth, loss scores are depth - 10,
 * draws are 0; equal scores are broken by priority: center, then corners
 * (0, 2, 6, 8), then edges (1, 3, 5, 7).
 */
class MinimaxAI {

    private val CENTER = Position(4)
    private val CORNERS = listOf(Position(0), Position(2), Position(6), Position(8))
    private val EDGES = listOf(Position(1), Position(3), Position(5), Position(7))
    private val PRIORITY = listOf(
        CENTER,
        *CORNERS.toTypedArray(),
        *EDGES.toTypedArray(),
    )

    /**
     * Terminal score from X's point of view: +1 for an X win, -1 for an O win,
     * 0 for a draw. Depth is only used to prefer faster wins and slower losses.
     */
    private fun terminalScore(state: GameState, depth: Int): Int {
        if (state.winner == Player.X) return 10 - depth
        if (state.winner == Player.O) return depth - 10
        return 0
    }

    /**
     * Value of [state] from X's point of view: positive is good for X, negative
     * good for O. Terminal positions return the fixed X score; empty positions
     * recurse over every legal child and take the maximum.
     */
    private fun valueOf(state: GameState, depth: Int): Int {
        if (state.isOver) return if (state.currentPlayer == Player.X) terminalScore(state, depth) else -terminalScore(state, depth)

        var best = Int.MIN_VALUE
        for (move in state.board.emptyPositions()) {
            val next = state.makeMove(move) ?: continue
            val child = -valueOf(next, depth + 1)
            if (child > best) best = child
        }
        return best
    }

    /**
     * Full minimax over the game tree. Every child is explored; the highest
     * value wins, and among equal values the highest-priority empty position
     * is kept (center, then corners, then edges).
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        var best: Position? = null
        var bestValue = Int.MIN_VALUE

        for (move in state.board.emptyPositions()) {
            val next = state.makeMove(move) ?: continue
            val childValue = -valueOf(next, depth = 1)

            val movePriority = PRIORITY.indexOfFirst { it == move }
            val bestPriority = if (best == null) Int.MAX_VALUE else PRIORITY.indexOfFirst { it == best }

            if (childValue > bestValue || (childValue == bestValue && movePriority < bestPriority)) {
                bestValue = childValue
                best = move
            }
        }
        return best
    }
}
