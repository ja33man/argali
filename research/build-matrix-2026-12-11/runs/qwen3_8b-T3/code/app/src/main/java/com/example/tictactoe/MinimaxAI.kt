package com.example.tictactoe

class MinimaxAI {
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null
        val moves = evaluateAllMoves(state)
        val bestScore = moves.maxByOrNull { it.score }?.score ?: return null
        return moves.first { it.score == bestScore && it.position == bestScorePosition(bestScore) }.position
    }

    private fun evaluateAllMoves(state: GameState): List<MoveScore> {
        return state.board.emptyPositions().map { position ->
            val newState = state.makeMove(position)!!
            val score = evaluateState(newState)
            MoveScore(position, score)
        }
    }

    private fun evaluateState(state: GameState): Int {
        if (state.isOver) {
            return if (state.winner == state.currentPlayer) 10 - state.depth else state.depth - 10
        }
        return evaluateAllMoves(state).map { evaluateState(it) }.maxOrNull() ?: 0
    }

    private fun bestScorePosition(score: Int): Position {
        val candidates = when (score) {
            10 -> listOf(Position(4))
            0 -> listOf(Position(0), Position(2), Position(6), Position(8))
            else -> listOf(Position(1), Position(3), Position(5), Position(7))
        }
        return candidates.firstOrNull { it.index == 4 } ?: candidates.first()
    }

    private data class MoveScore(val position: Position, val score: Int)
}

private fun GameState.depth(): Int {
    var depth = 0
    var currentPlayer = this.currentPlayer
    var state = this
    while (true) {
        state = state.makeMove(state.board.emptyPositions().first())!!
        depth++
        currentPlayer = currentPlayer.opponent
        if (state.isOver) break
    }
    return depth
}