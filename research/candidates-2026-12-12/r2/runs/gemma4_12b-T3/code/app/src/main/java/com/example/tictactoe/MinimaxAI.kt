package com.example.tictactoe

class MinimaxAI {

    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val moves = state.board.emptyPositions()
        var bestScore = Int.MIN_VALUE
        var bestMove: Position? = null

        // Tie-breaking order: center (4), corners (0, 2, 6, 8), edges (1, 3, 5, 7)
        val tieBreakOrder = listOf(4, 0, 2, 6, 8, 1, 3, 5, 7)

        // Sort moves by tie-break preference
        val sortedMoves = moves.sortedBy { tieBreakOrder.indexOf(it.index) }

        for (move in sortedMoves) {
            val nextState = state.makeMove(move)
            if (nextState == null) continue

            // We want to maximize the score for the player who is about to move in 'state'.
            // minimax(nextState) returns the best score for the player whose turn it is in 'nextState'.
            // Since 'nextState' is the state after 'move', the player whose turn it is in 'nextState'
            // is the opponent of the player who made 'move'.
            // The score we want to maximize is the score for the player who made 'move'.
            // In our minimax, the score is relative to the player whose turn it is.
            // So, if we are at 'state' and it's our turn, we want to maximize the score.
            // After we make a move, it's the opponent's turn in 'nextState'.
            // minimax(nextState) will return the best score for the opponent.
            // Therefore, we want to minimize the score returned by minimax(nextState).
            
            val score = -minimax(nextState, 0)
            if (score > bestScore) {
                bestScore = score
                bestMove = move
            }
        }

        return bestMove
    }

    private fun minimax(state: GameState, depth: Int): Int {
        if (state.isOver) {
            return when {
                state.winner == state.currentPlayer -> 10 - depth
                state.winner == state.currentPlayer.opponent -> depth - 10
                else -> 0
            }
        }

        val moves = state.board.emptyPositions()
        var bestScore = Int.MIN_VALUE

        for (move in moves) {
            val nextState = state.makeMove(move)
            if (nextState == null) continue

            // The score returned by minimax(nextState) is the best score for the player
            // whose turn it is in 'nextState'.
            // We want to minimize that score because it's the opponent's turn.
            val score = -minimax(nextState, depth + 1)
            if (score > bestScore) {
                bestScore = score
            }
        }
        return bestScore
    }
}
