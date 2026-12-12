package com.example.tictactoe

class MinimaxAI {

    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null
        return minimax(state, state.currentPlayer, Int.MAX_VALUE, Int.MIN_VALUE, true)
    }

    private fun minimax(
        state: GameState,
        aiPlayer: Player,
        alpha: Int,
        beta: Int,
        isMaximizing: Boolean
    ): Position? {
        if (state.isOver) {
            val score = evaluate(state)
            return if (score > 0) {
                findWinningMove(state, aiPlayer)
            } else if (score < 0) {
                findLosingMove(state, aiPlayer)
            } else {
                null
            }
        }

        val emptyPositions = state.board.emptyPositions()
        var bestPosition: Position? = null
        var bestScore: Int = if (isMaximizing) Int.MIN_VALUE else Int.MAX_VALUE

        for (pos in emptyPositions) {
            val newState = state.makeMove(pos)!!
            val score = minimax(newState, aiPlayer, alpha, beta, !isMaximizing)
            if (isMaximizing) {
                if (score != null) {
                    if (bestPosition == null || score.index > bestPosition!!.index) {
                        bestScore = score.index
                        bestPosition = pos
                    }
                }
                if (bestScore > alpha) alpha = bestScore
                if (beta <= alpha) break
            } else {
                if (score != null) {
                    if (bestPosition == null || score.index < bestPosition!!.index) {
                        bestScore = score.index
                        bestPosition = pos
                    }
                }
                if (bestScore < beta) beta = bestScore
                if (beta <= alpha) break
            }
        }

        return bestPosition
    }

    private fun evaluate(state: GameState): Int {
        val winner = state.winner
        return when {
            winner == Player.X -> 10
            winner == Player.O -> -10
            else -> 0
        }
    }

    private fun findWinningMove(state: GameState, aiPlayer: Player): Position? {
        val emptyPositions = state.board.emptyPositions()
        for (pos in emptyPositions) {
            val newState = state.makeMove(pos)!!
            if (newState.winner == aiPlayer) {
                return pos
            }
        }
        return null
    }

    private fun findLosingMove(state: GameState, aiPlayer: Player): Position? {
        val emptyPositions = state.board.emptyPositions()
        for (pos in emptyPositions) {
            val newState = state.makeMove(pos)!!
            if (newState.winner == aiPlayer.opponent) {
                return pos
            }
        }
        return null
    }
}
