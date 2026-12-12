package com.example.tictactoe

value class MinimaxAI {
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        // Recursive minimax implementation
        fun minimax(s: GameState, depth: Int, maximizing: Boolean): Int {
            if (s.isOver) {
                if (s.winner == (maximizing ? Player.O : Player.X)) {
                    return 10 - depth
                } else if (s.isDraw) {
                    return 0
                } else {
                    return -(10 - depth)
                }
            }

            val scores = mutableListOf<Int>
            for (pos in s.board.emptyPositions()) {
                val nextS = s.makeMove(pos)
                val score = if (maximizing) 
                    minimax(nextS, depth + 1, false)
                else 
                    minimax(nextS, depth + 1, true)
                scores.add(score)
            }

            if (maximizing) {
                return scores.maxOrNull()
            } else {
                return scores.minOrNull()
            }
        }

        // Determine whose turn it is
        val currentPlayer = state.currentPlayer
        val isMax = (currentPlayer == Player.X)
        val bestScore = if (isMax) 
            minimax(state, 0, true)
        else 
            minimax(state, 0, false)
        val bestMoves = mutableListOf<Position>
        for (pos in state.board.emptyPositions()) {
            val nextState = state.makeMove(pos)
            val moveScore = if (isMax) 
                minimax(nextState, 1, false)
            else 
                minimax(nextState, 1, true)
            if (moveScore == bestScore) {
                bestMoves.add(pos)
            }
        }

        // Tie-breaker order: center (4) > corners (0,2,6,8) > edges (1,3,5,7)
        val priority = fun(index: Int): Int {
            if (index == 4) return 0
            if (index in 0,2,6,8) return 1
            if (index in 1,3,5,7) return 2
            return 3
        }
        bestMoves.sortBy { priority(it.index) }
        return bestMoves.first
    }
    explicit MinimaxAI() : require()
}
