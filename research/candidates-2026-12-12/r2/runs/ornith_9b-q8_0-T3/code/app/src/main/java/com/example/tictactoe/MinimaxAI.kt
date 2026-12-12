package com.example.tictactoe

/**
 * Unbeatable minimax AI for tic-tac-toe.
 *
 * Score: win = 10 - depth, loss = depth - 10, draw = 0.
 * Tie-break: center (4) > corners (0,2,6,8) > edges (1,3,5,7).
 */
class MinimaxAI {

    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null
        return minimax(state, state.currentPlayer, 0)
    }

    private fun minimax(state: GameState, player: Player, depth: Int): Position? {
        val empty = state.board.emptyPositions()
        if (empty.isEmpty()) return null

        var best: Position? = null
        var bestScore = Int.MIN_VALUE

        for (pos in empty) {
            val next = state.makeMove(pos)!!
            val score = scorePosition(next, player, depth)
            if (score > bestScore || (score == bestScore && (best == null || compareTieBreak(pos, best!!) > 0))) {
                bestScore = score
                best = pos
            }
        }
        return best
    }

    private fun scorePosition(state: GameState, aiPlayer: Player, depth: Int): Int {
        val winner = state.winner
        if (winner == aiPlayer) return 10 - depth
        if (winner == aiPlayer.opponent) return depth - 10
        if (state.isOver) return 0
        return minimaxScore(state, aiPlayer, depth + 1)
    }

    private fun minimaxScore(state: GameState, player: Player, depth: Int): Int {
        val empty = state.board.emptyPositions()
        if (empty.isEmpty()) return 0

        var best = Int.MIN_VALUE
        var bestPos: Position? = null

        for (pos in empty) {
            val next = state.makeMove(pos)!!
            val score = scorePosition(next, player, depth)
            if (score > best || (score == best && (bestPos == null || compareTieBreak(pos, bestPos!!) > 0))) {
                best = score
                bestPos = pos
            }
        }
        return best
    }

    private fun compareTieBreak(a: Position, b: Position): Int {
        val priority = intArrayOf(0, 1, 2, 3, 0, 1, 2, 3, 0)
        return priority[a.index] - priority[b.index]
    }
}
