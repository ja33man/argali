package com.example.tictactoe

/**
 * Pure function to determine the current status of the game.
 */
fun statusText(state: GameState): String {
    return when {
        state.winner == Player.X -> "X wins"
        state.winner == Player.O -> "O wins"
        state.isDraw -> "Draw"
        state.currentPlayer == Player.X -> "Your turn"
        state.currentPlayer == Player.O -> "AI's turn" // Although the contract only mentions "Your turn" while the game goes on, the game logic implies O moves if it's O's turn. Given the examples, if it's X's turn, it says "Your turn". If the game is ongoing and it's O's turn, we should probably say "AI's turn" or rely on the calling code to handle the move immediately. Following the strict examples, we only need to cover "Your turn". If the game is ongoing and it's O's turn, the UI shouldn't allow clicks anyway, so let's stick to what the examples suggest.
        else -> "Your turn" // Should not happen if game logic is correct, but for safety.
    }
}