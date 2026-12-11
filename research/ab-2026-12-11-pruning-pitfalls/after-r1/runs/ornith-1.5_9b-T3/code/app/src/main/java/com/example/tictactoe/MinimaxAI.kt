package com.example.tictactoe

/**
 * Unbeatable computer player: a full minimax over the game tree.
 *
 * The player is stateless and safe to reuse. [bestMove] returns the best move
 * for [GameState.currentPlayer], or null when the game is over.
 *
 * Scoring (from the contract):
 *  - win = 10 - depth   (prefer faster wins)
 *  - loss = depth - 10  (prefer slower losses)
 *  - draw = 0
 *
 * Among equal scores the tie-break prefers, in order:
 *  - the center 4
 *  - the corners 0, 2, 6, 8
 *  - the edges 1, 3, 5, 7
 */
class MinimaxAI {

    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        val moves = state.board.emptyPositions()

        // Order the moves by the tie-break priority so that, among equal scores,
        // the center wins, then corners (0, 2, 6, 8), then edges (1, 3, 5, 7).
        val tieBreak = intArrayOf(4, 0, 2, 6, 8, 1, 3, 5, 7)
        val orderedMoves = moves.sortedBy { move -> tieBreak.indexOf(move.index) }

        var bestMove: Position? = null
        var bestScore = Int.MIN_VALUE

        for (move in orderedMoves) {
            val nextState = state.makeMove(move)!!
            val score = -minimax(nextState, state.currentPlayer.opponent, state.board.depth())
            if (score > bestScore) {
                bestScore = score
                bestMove = move
            }
        }

        return bestMove
    }

    /**
     * Minimax score from [state] for [aiPlayer] (the player trying to maximise).
     *
     * Terminal states are scored directly:
     *  - a win for [aiPlayer] scores 10 - depth,
     *  - a loss for [aiPlayer] scores depth - 10,
     *  - a draw scores 0.
     * Otherwise it recurses and returns the max over the possible moves.
     */
    private fun minimax(state: GameState, aiPlayer: Player, depth: Int): Int {
        if (state.isOver) {
            return scoreTerminal(state, aiPlayer, depth)
        }

        val moves = state.board.emptyPositions()
        var best = Int.MIN_VALUE
        for (move in moves) {
            val nextState = state.makeMove(move)!!
            best = maxOf(best, -minimax(nextState, aiPlayer.opponent, depth + 1))
        }
        return best
    }

    private fun scoreTerminal(state: GameState, aiPlayer: Player, depth: Int): Int {
        val winner = state.winner
        return when {
            winner == aiPlayer -> 10 - depth
            winner == aiPlayer.opponent -> depth - 10
            else -> 0 // draw
        }
    }

    /** Number of filled cells, used as the depth measure for scoring. */
    private fun Board.depth(): Int = 9 - cells.count { it == null }
}
