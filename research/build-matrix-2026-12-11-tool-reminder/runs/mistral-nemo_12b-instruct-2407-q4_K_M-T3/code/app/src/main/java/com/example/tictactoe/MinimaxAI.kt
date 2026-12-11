package com.example.tictactoe

class MinimaxAI {
    fun bestMove(state: GameState): Position? {
        if (state.isOver) return null

        val currentPlayer = state.currentPlayer
        val opponent = currentPlayer.opponent

        // Check if the current player can win in the next move
        for (position in state.board.emptyPositions()) {
            val newState = state.makeMove(position)!!
            if (newState.winner == currentPlayer) return position
        }

        // If the current player cannot win, check if the opponent can win in the next move
        // and block them if possible
        for (position in state.board.emptyPositions()) {
            val newState = state.makeMove(position)!!
            if (newState.winner == opponent) return position
        }

        // If no winning or blocking move is found, choose the center position as the best move
        return Position(4)
    }
}