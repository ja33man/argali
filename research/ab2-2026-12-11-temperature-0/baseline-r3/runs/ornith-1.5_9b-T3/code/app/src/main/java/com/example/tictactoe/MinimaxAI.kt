package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * The AI plays whatever [GameState.currentPlayer] is for the current state, so it
 * can be used for either X or O. It is stateless and safe to reuse.
 *
 * Scoring: a win scores [10 - depth] (faster wins are better), a loss scores
 * [depth - 10] (slower losses are better), and a draw scores 0. When several
 * moves share the best score the tie-break prefers the center (4), then the
 * corners (0, 2, 6, 8), then the edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * Returns the best move for [state.currentPlayer], or null when the game is
     * already over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }
        val empty = state.board.emptyPositions()

        // Evaluate every empty cell by minimax, keeping the best score and the
        // tie-break priority of the move itself.
        val scored = empty.map { pos ->
            val score = minimax(state.board.place(pos, state.currentPlayer), state.currentPlayer)
            val tieBreak = tieBreakPriority(pos)
            pos to (score, tieBreak)
        }

        // Pick the highest score; ties are broken by the move's tie-break priority.
        return scored.maxByOrNull { it.second.first to it.second.second }?.first?.first
    }

    /**
     * Minimax value for [board] from the perspective of [player], the player who
     * is to move at the top of this call. The value is the best score the current
     * player can guarantee.
     */
    private fun minimax(board: Board, player: Player): Int {
        val winner = board.winner()
        if (winner != null) {
            return if (winner == player) 10 - depth(board) else depth(board) - 10
        }
        if (board.isFull()) {
            return 0 // draw
        }
        var bestScore = Int.MIN_VALUE
        for (position in board.emptyPositions()) {
            val nextBoard = board.place(position, player)
            val nextPlayer = player.opponent
            val score = -minimax(nextBoard, nextPlayer)
            if (score > bestScore) {
                bestScore = score
            }
        }
        return bestScore
    }

    /** Depth of the board: the number of cells already filled. */
    private fun depth(board: Board): Int = board.cells.count { it != null }

    /**
     * Tie-break priority for a move: higher is preferred.
     * Center (4) = 100, corners (0, 2, 6, 8) = 50, edges (1, 3, 5, 7) = 0.
     */
    private fun tieBreakPriority(pos: Position): Int {
        return when (pos.index) {
            4 -> 100
            0, 2, 6, 8 -> 50
            else -> 0
        }
    }
}
