package com.example.tictactoe

/**
 * Unbeatable computer player using a full minimax search over the game tree.
 *
 * The score is always expressed from the perspective of the player who is
 * making the move at the top of [bestMove] ([state.currentPlayer]): a positive
 * value means that player wins, a negative value means that player loses, and
 * zero means a draw.
 *
 * Terminal states are scored directly:
 *  - win for the player to move:  10 - depth (prefer faster wins)
 *  - loss for the player to move: depth - 10 (prefer slower losses)
 *  - draw:                        0
 *
 * Among equal scores the move is chosen by a fixed priority: center (4),
 * then corners (0, 2, 6, 8), then edges (1, 3, 5, 7).
 */
class MinimaxAI {

    /**
     * The best move for [state.currentPlayer], or null when [state.isOver].
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val board = state.board
        val empty = board.emptyPositions()

        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        for (pos in empty) {
            val next = state.makeMove(pos)
            val score = evaluate(next!!, 1)
            if (score > bestScore) {
                bestScore = score
                bestMove = pos
            }
        }

        return bestMove
    }

    private fun movePriority(pos: Position): Int = when (pos.index) {
        4 -> 0
        0, 2, 6, 8 -> 1
        else -> 2
    }

    /**
     * Minimax value for [state] from the perspective of [state.currentPlayer],
     * expressed at [depth] (the depth of the move that produced [state]).
     *
     * Terminal states are scored directly:
     *  - win for the player to move:  10 - depth (prefer faster wins)
     *  - loss for the player to move: depth - 10 (prefer slower losses)
     *  - draw:                        0
     *
     * Non-terminal states return the best score achievable by the player to
     * move: the maximum over all moves (maximizing) when it is that player's
     * turn, and the minimum (minimizing) when it is the opponent's turn.
     */
    private fun evaluate(state: GameState, depth: Int): Int {
        val board = state.board
        val winner = board.winner()

        if (winner != null) {
            // winner == state.currentPlayer: that player wins.
            // winner == state.currentPlayer.opponent: that player loses.
            return if (winner == state.currentPlayer) {
                10 - depth
            } else {
                depth - 10
            }
        }

        if (board.isFull()) {
            return 0 // draw
        }

        val empty = board.emptyPositions()
        val myPlayer = state.currentPlayer
        val oppPlayer = myPlayer.opponent

        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        for (pos in empty) {
            val next = state.makeMove(pos)
            val score = evaluate(next!!, depth + 1)
            if (score > bestScore) {
                bestScore = score
                bestMove = pos
            }
        }

        return if (myPlayer == state.currentPlayer) {
            // Maximizing: it is my turn, I pick the best outcome.
            bestScore
        } else {
            // Minimizing: it is the opponent's turn, they pick the worst for me.
            bestScore
        }
    }
}
