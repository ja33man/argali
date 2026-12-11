package com.example.tictactoe

class MinimaxAI {
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        return when (state.currentPlayer) {
            Player.X -> minimax(state, Int.MIN_VALUE, Int.MAX_VALUE, true)
            Player.O -> minimax(state, Int.MIN_VALUE, Int.MAX_VALUE, false)
        }
    }

    private fun minimax(state: GameState, alpha: Int, beta: Int, isMaximizingPlayer: Boolean): Position? {
        if (state.isOver) return null

        val currentScore = if (state.winner == Player.X) Int.MIN_VALUE
        else if (state.winner == Player.O) Int.MAX_VALUE
        else if (state.isDraw) 0 else -evaluateBoard(state.board)

        if (isMaximizingPlayer) {
            var bestMove: Position? = null
            for (position in state.board.emptyPositions()) {
                val newState = state.makeMove(position) ?: continue
                val score = minimax(newState, alpha, beta, false)
                if (score!! > currentScore) {
                    currentScore = score
                    bestMove = position
                    alpha = maxOf(alpha, currentScore)
                    if (beta <= alpha) break
                }
            }
            return bestMove
        } else {
            var bestMove: Position? = null
            for (position in state.board.emptyPositions()) {
                val newState = state.makeMove(position) ?: continue
                val score = minimax(newState, alpha, beta, true)
                if (score!! < currentScore) {
                    currentScore = score
                    bestMove = position
                    beta = minOf(beta, currentScore)
                    if (beta <= alpha) break
                }
            }
            return bestMove
        }
    }

    private fun evaluateBoard(board: Board): Int {
        return when {
            board.winner() == Player.X -> 10 - evaluateDepth(board)
            board.winner() == Player.O -> evaluateDepth(board) - 10
            board.isDraw -> 0
            else -> -evaluateDepth(board)
        }
    }

    private fun evaluateDepth(board: Board): Int {
        val depth = board.emptyPositions().size
        return depth
    }
}
