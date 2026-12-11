package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * Scoring (see contract `minimax_ai`):
 *  - a winning move scores `10 - depth` (faster wins are better),
 *  - a losing move scores `depth - 10` (slower losses are better),
 *  - a draw scores `0`.
 *
 * Among moves with equal score we prefer the center (4), then the corners
 * (0, 2, 6, 8), then the edges (1, 3, 5, 7). We iterate the candidate positions
 * in exactly that order and return the first one that reaches the best score,
 * which gives the required tie-break for free.
 *
 * Note: the root position is never itself a candidate, so the tie-break only
 * ever compares actual moves. That matters because when every move yields the
 * same score (e.g. an opening move on an empty board that leads to a draw),
 * the center must win the tie-break.
 */
class MinimaxAI {

    /**
     * The best move for state.currentPlayer, or null when the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        // Best score achievable by the current player over all candidate moves.
        val bestScore = empties(state).maxOf { move ->
            minimax(state.makeMove(move)!!, state.currentPlayer, 2)
        }

        // Iterate candidates in tie-break order: center, then corners 0,2,6,8,
        // then edges 1,3,5,7. The first move that reaches the best score wins.
        val empties = empties(state).sortedWith(TieBreakOrder)
        for (position in empties) {
            if (minimax(state.makeMove(position)!!, state.currentPlayer, 2) == bestScore) {
                return position
            }
        }

        error("No available move reaches bestScore")
    }

    /**
     * Minimax value of [state] for [playerToEvaluate], i.e. the best score
     * achievable by [playerToEvaluate] under perfect play. Used to score the
     * candidate moves from [bestMove] and to search the rest of the tree.
     */
    private fun minimax(state: GameState, playerToEvaluate: Player, depth: Int): Int {
        val winner = state.board.winner()

        // Terminal node: the game is over.
        if (winner != null) {
            return if (winner == playerToEvaluate) 10 - depth else depth - 10
        }
        if (state.board.isFull()) {
            return 0 // draw
        }

        val player = if (state.currentPlayer == playerToEvaluate) {
            // It is our turn: maximize.
            var best = Int.MIN_VALUE
            for (move in state.board.emptyPositions()) {
                val next = state.makeMove(move)!!
                best = maxOf(best, minimax(next, playerToEvaluate, depth + 1))
            }
            best
        } else {
            // It is the opponent's turn: minimize.
            var worst = Int.MAX_VALUE
            for (move in state.board.emptyPositions()) {
                val next = state.makeMove(move)!!
                worst = minOf(worst, minimax(next, playerToEvaluate, depth + 1))
            }
            worst
        }
        return best
    }

    /**
     * Empty positions of [state] sorted by tie-break priority: center first,
     * then corners (0, 2, 6, 8), then edges (1, 3, 5, 7), ascending index
     * within each group.
     */
    private fun empties(state: GameState): List<Position> =
        state.board.emptyPositions().sortedWith(TieBreakOrder)

    /** Ascending index order within each priority group. */
    private val TieBreakOrder: Comparator<Position> = compareBy({ it.index }, { priorityOf(it) })
}

private enum class Priority { CENTER, CORNER, EDGE }

private fun priorityOf(position: Position): Priority = when (position.index) {
    4 -> Priority.CENTER
    0, 2, 6, 8 -> Priority.CORNER
    else -> Priority.EDGE
}
