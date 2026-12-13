package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.Player
import com.example.tictactoe.Position

/**
 * Implementation of the Minimax algorithm for an unbeatable computer player.
 *
 * The scores are always from the point of view of the player to move at the root.
 * Win = 10 - depth, Loss = depth - 10, Draw = 0.
 * Ties are broken by the order: 4, 0, 2, 6, 8, 1, 3, 5, 7.
 */
class MinimaxAI {

    // Tie-breaking order: 4, 0, 2, 6, 8, 1, 3, 5, 7
    private val tieBreakerOrder = listOf(4, 0, 2, 6, 8, 1, 3, 5, 7)

    /**
     * Finds the best move for the current player in the given game state.
     *
     * @param state The current state of the game.
     * @return The best move Position, or null if the game is over.
     */
    fun bestMove(state: GameState): Position? {
        if (state.isOver) {
            return null
        }

        var bestScore = Double.NEGATIVE_INFINITY
        var bestMove: Position? = null

        // Iterate through all possible moves in the specified tie-breaking order
        for (index in tieBreakerOrder) {
            val pos = Position(index)
            if (state.board[pos] == null) {
                // Make the move
                val newCells = state.board.cells.toMutableList().apply { this[index] = state.currentPlayer }
                val newBoard = Board(newCells)
                val nextState = GameState(newBoard, if (state.currentPlayer == Player.X) Player.O else Player.X)

                // Evaluate the move
                // The minimax function returns the score from the perspective of the player whose turn it is in that state (nextState.currentPlayer).
                // We need the score relative to the *current* player (state.currentPlayer).
                // Since the recursive call evaluates from the perspective of nextState.currentPlayer,
                // and we want the score from state.currentPlayer's perspective, we must adjust the score if nextState.currentPlayer is the opponent.
                // However, the minimax implementation below handles this by always scoring relative to the root player (state.currentPlayer).
                val score = minimax(nextState, 0, state.currentPlayer)

                // Check if this move is better than the current best move
                if (score > bestScore) {
                    bestScore = score
                    bestMove = pos
                }
                // Tie-breaking is implicitly handled by iterating in the correct order (tieBreakerOrder)
            }
        }

        return bestMove
    }

    /**
     * Recursive minimax function.
     *
     * @param state The current game state.
     * @param depth The current depth of the search tree.
     * @param maximizingPlayer The player whose perspective we are scoring from (the player at the root of the search).
     * @return The minimax score from the perspective of the maximizingPlayer.
     */
    private fun minimax(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        if (state.isOver) {
            return evaluate(state, depth, maximizingPlayer)
        }

        val currentPlayer = state.currentPlayer

        if (currentPlayer == maximizingPlayer) {
            // Maximizing player's turn (relative to the root)
            var maxEval = Double.NEGATIVE_INFINITY
            for (index in 0..8) {
                val pos = Position(index)
                if (state.board[pos] == null) {
                    // Make the move
                    val newCells = state.board.cells.toMutableList().apply { this[index] = currentPlayer }
                    val newBoard = Board(newCells)
                    val nextState = GameState(newBoard, if (currentPlayer == Player.X) Player.O else Player.X)

                    // Recurse: The next player is the opponent of the maximizingPlayer
                    val eval = minimax(nextState, depth + 1, maximizingPlayer)
                    maxEval = maxOf(maxEval, eval)
                }
            }
            return maxEval
        } else {
            // Minimizing player's turn (relative to the root)
            var minEval = Double.POSITIVE_INFINITY
            for (index in 0..8) {
                val pos = Position(index)
                if (state.board[pos] == null) {
                    // Make the move
                    val newCells = state.board.cells.toMutableList().apply { this[index] = currentPlayer }
                    val newBoard = Board(newCells)
                    val nextState = GameState(newBoard, if (currentPlayer == Player.X) Player.O else Player.X)

                    // Recurse: The next player is the opponent of the maximizingPlayer
                    val eval = minimax(nextState, depth + 1, maximizingPlayer)
                    minEval = minOf(minEval, eval)
                }
            }
            return minEval
        }
    }

    /**
     * Evaluates the terminal state based on the perspective of the maximizingPlayer.
     *
     * @param state The terminal game state.
     * @param depth The depth at which the terminal state was reached.
     * @param maximizingPlayer The player whose perspective we are scoring from.
     * @return The score.
     */
    private fun evaluate(state: GameState, depth: Int, maximizingPlayer: Player): Double {
        if (state.winner == maximizingPlayer) {
            // Win for the maximizing player
            return 10.0 - depth
        } else if (state.winner != null) {
            // Loss for the maximizing player (winner is the opponent)
            return depth - 10.0
        } else {
            // Draw
            return 0.0
        }
    }
}