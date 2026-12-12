package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI

/**
 * The main composable screen for the Tic-Tac-Toe game.
 * The human player is X, and the AI plays as O.
 */
@Composable
fun TicTacToeScreen() {
    // State holds the current game state, initialized to the starting state.
    var gameState by remember { mutableStateOf(GameState.initial()) }
    val minimaxAI = remember { MinimaxAI() }

    // Function to handle a cell tap
    val onCellClick: (Position) -> Unit = { position ->
        if (gameState.isOver) return@onCellClick

        // 1. Human (X) makes a move
        val nextStateX = gameState.makeMove(position)
        if (nextStateX == null) return@onCellClick // Should not happen if not over, but safe guard

        // Update state after X's move
        gameState = nextStateX

        // 2. AI (O) responds if the game is not over
        if (!gameState.isOver) {
            val bestMoveO = minimaxAI.bestMove(gameState)
            if (bestMoveO != null) {
                val nextStateO = gameState.makeMove(bestMoveO)
                if (nextStateO != null) {
                    gameState = nextStateO
                }
            }
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Status Text
        Text(
            text = statusText(gameState),
            modifier = Modifier.testTag("status")
        )

        // Game Grid
        Column(
            modifier = Modifier.padding(16.dp)
        ) {
            for (i in 0 until 9) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceAround
                ) {
                    for (j in 0 until 3) {
                        val index = i * 3 + j
                        val position = Position(index)
                        val cellContent = gameState.board.get(position)

                        // Cell display
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .aspectRatio(1f)
                                .clickable { onCellClick(position) }
                                .testTag("cell_$index")
                                .padding(4.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = cellContent?.toString() ?: "",
                                style = MaterialTheme.typography.headlineLarge
                            )
                        }
                    }
                }
            }
        }

        // Restart Button
        Button(
            onClick = { gameState = GameState.initial() },
            modifier = Modifier.testTag("restart")
        ) {
            Text("Restart")
        }
    }
}