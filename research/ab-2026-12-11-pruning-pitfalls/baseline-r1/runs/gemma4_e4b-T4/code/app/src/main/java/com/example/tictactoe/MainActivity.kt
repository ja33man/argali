package com.example.tictactoe

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.example.tictactoe.ui.theme.TicTacToeTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            TicTacToeTheme {
                // State management is crucial here to handle the restart functionality
                var gameState by remember { mutableStateOf(GameState.initial()) }
                
                // Handle the move when X taps a cell
                val handleMove: (Position) -> Unit = { position ->
                    if (gameState.currentPlayer == Player.X && gameState.board.get(position) == null && !gameState.isOver) {
                        val nextState = gameState.makeMove(position)
                        if (nextState != null) {
                            gameState = nextState
                        }
                    }
                }

                // Handle restart
                val handleRestart: () -> Unit = {
                    gameState = GameState.initial()
                }

                // AI turn handling logic (O's turn)
                LaunchedEffect(gameState) {
                    if (gameState.currentPlayer == Player.O && !gameState.isOver && gameState.board.emptyPositions().isNotEmpty()) {
                        val ai = MinimaxAI()
                        val move = ai.bestMove(gameState)
                        if (move != null) {
                            val nextState = gameState.makeMove(move)
                            if (nextState != null) {
                                gameState = nextState
                            }
                        }
                    }
                }

                // Pass state and handlers to the screen
                TicTacToeScreen(
                    game = gameState,
                    onMove = handleMove,
                    onRestart = handleRestart
                )
            }
        }
    }
}
