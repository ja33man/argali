package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI
import com.example.tictactoe.Position
import com.example.tictactoe.Player
import com.example.tictactoe.TicTacToeScreen
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow

@Composable
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }
    val minimaxAI = remember { MinimaxAI() }

    // Function to handle a cell click
    val onCellClick: (Int) -> Unit = { index ->
        if (gameState.isOver || gameState.currentPlayer != Player.X) return@onCellClick

        val position = Position(index)
        val nextState = gameState.makeMove(position)

        if (nextState != null) {
            if (nextState.isOver) {
                gameState = nextState
                return@onCellClick
            }

            // Game continues, AI (O) responds
            val aiMove = minimaxAI.bestMove(nextState)
            if (aiMove != null) {
                val finalState = nextState.makeMove(aiMove)
                gameState = finalState
            } else {
                // Should not happen if nextState.isOver is false, but update state defensively
                gameState = nextState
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
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineMedium
        )

        // Game Grid
        Column(
            modifier = Modifier.padding(20.dp)
        ) {
            for (i in 0 until 9) {
                val cellContent = gameState.board.get(Position(i))?.name ?: ""
                val isOccupied = gameState.board.get(Position(i)) != null
                
                // Determine if the cell is clickable (only if game is not over and it's X's turn)
                val isClickable = !gameState.isOver && gameState.currentPlayer == Player.X && !isOccupied

                Text(
                    text = cellContent,
                    modifier = Modifier
                        .padding(4.dp)
                        .aspectRatio(1f)
                        .clickable(enabled = isClickable) {
                            onCellClick(i)
                        }
                        .testTag("cell_$i"),
                    textAlign = TextAlign.Center,
                    fontSize = 48.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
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

@Preview(showBackground = true)
@Composable
fun TicTacToeScreenPreview() {
    MaterialTheme {
        TicTacToeScreen()
    }
}