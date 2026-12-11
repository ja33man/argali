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
import com.example.tictactoe.Player
import com.example.tictactoe.Position
import com.example.tictactoe.Board
import androidx.activity.ComponentActivity
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }
    val ai = remember { MinimaxAI() }

    val onCellClick: (Int) -> Unit = { index ->
        // Only proceed if the game is not over AND it is X's turn
        if (gameState.isOver || gameState.currentPlayer == Player.O) return@onCellClick

        val position = Position(index)
        val newState = gameState.makeMove(position)

        if (newState != null) {
            // Human (X) played successfully. Now, AI (O) must respond if the game isn't over.
            if (!newState.isOver) {
                val aiMove = ai.bestMove(newState)
                if (aiMove != null) {
                    val finalState = newState.makeMove(aiMove)
                    if (finalState != null) {
                        gameState = finalState
                    }
                }
            } else {
                // Game ended after X's move (X won or drew immediately)
                gameState = newState
            }
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = statusText(gameState),
            modifier = Modifier.testTag("status")
        )
        Spacer(modifier = Modifier.height(24.dp))
        
        // 3x3 Grid
        Column {
            for (i in 0 until 3) {
                Row {
                    for (j in 0 until 3) {
                        val index = i * 3 + j
                        val position = Position(index)
                        val cellContent = gameState.board.get(position)

                        val displayChar = when (cellContent) {
                            Player.X -> "X"
                            Player.O -> "O"
                            else -> ""
                        }

                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .aspectRatio(1f)
                                .clickable { onCellClick(index) }
                                .testTag("cell_$index")
                        ) {
                            Text(text = displayChar, style = MaterialTheme.typography.headlineLarge)
                        }
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
            }
        }

        Spacer(modifier = Modifier.height(32.dp))
        
        Button(
            onClick = { gameState = GameState.initial() },
            modifier = Modifier.testTag("restart")
        ) {
            Text("Restart")
        }
    }
}

@Preview(showBackground = true)
@Composable
fun PreviewTicTacToeScreen() {
    MaterialTheme {
        TicTacToeScreen()
    }
}