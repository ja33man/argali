package com.example.tictactoe

import kotlin.math.max
import kotlin.math.min

class MinimaxAI {
    fun bestMove(state: GameState): Position?
    {
        if (state.isOver) return null

        val currentPlayer = state.currentPlayer
        val board = state.board
        val emptyPositions = board.emptyPositions()
        if (emptyPositions.isEmpty()) return null

        var bestScore = -10000
        var bestMovePos: Int? = null

        for (pos in emptyPositions) {
            if (board.get(pos) != null) continue

            val nextState = state.makeMove(pos)
            val depth = 1 + emptyPositions.size
            val score = minimaxEval(nextState, currentPlayer, depth)

            val tieBreak = tieBreaker(pos)

            if (bestScore < score ||
                (bestScore == score && (bestMovePos == null || tieBreak > tieBreaker(pos)))) {
                bestScore = score
                bestMovePos = pos
            }
        }
        bestMovePos?.let { Position(*it) }
        
    }

    private fun minimaxEval(state: GameState, player: Player, depth: Int): Int {
        if (state.isOver) return 0
        val emptyCells = state.board.emptyPositions()
        if (emptyCells.isEmpty()) return 0
        val whoseTurn = state.currentPlayer
        if (whoseTurn == player) {
            // Maximize
            return emptyCells.reduceMax { acc, pos ->
                val child = state.makeMove(pos)
                val childScore = minimaxEval(child, player, depth + 1)
                max(acc, childScore)
            } ?? -10000
        } else {
            // Minimize
            return emptyCells.reduceMin { acc, pos ->
                val child = state.makeMove(pos)
                val childScore = minimaxEval(child, player, depth + 1)
                min(acc, childScore)
            } ?? 10000
        }
    }

    private fun tieBreaker(position: Position): Int {
        val idx = position.index
        if (idx == 4) return 0
        if (idx in 0, 2, 6, 8) return 1
        if (idx in 1, 3, 5, 7) return 2
        throw IllegalArgumentException()
    }
}