package com.example.tictactoe

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.tooling.preview.PreviewParameterProvider
import androidx.compose.ui.tooling.preview.PreviewParameter
import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI
import com.example.tictactoe.Player
import com.example.tictactoe.Position
import com.example.tictactoe.Board
import com.example.tictactoe.statusText

@Composable
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }
    val minimaxAI = remember { MinimaxAI() }

    // Function to handle a human move (X)
    val onHumanMove: (Position) -> Unit = { position ->
        if (gameState.currentPlayer == Player.X && !gameState.isOver) {
            val nextState = gameState.makeMove(position)
            if (nextState != null) {
                // Human moved, now AI (O) responds
                val aiMove = minimaxAI.bestMove(nextState)
                if (aiMove != null) {
                    val finalState = nextState.makeMove(aiMove)
                    if (finalState != null) {
                        gameState = finalState
                    }
                }
            }
        }
    }

    // Function to handle restart
    val onRestart: () -> Unit = {
        gameState = GameState.initial()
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
            modifier = Modifier.padding(16.dp)
        ) {
            for (i in 0 until 9) {
                val position = Position(i)
                val cellContent = gameState.board.get(position)
                val isXTurn = gameState.currentPlayer == Player.X
                val isGameOver = gameState.isOver

                // Determine if the cell is clickable
                val isClickable = isXTurn && !isGameOver && cellContent == null

                Text(
                    text = cellContent?.name ?: "",
                    modifier = Modifier
                        .padding(4.dp)
                        .aspectRatio(1f)
                        .clickable(enabled = isClickable) {
                            onHumanMove(position)
                        }
                        .testTag("cell_$i"),
                    textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.displaySmall
                )
            }
        }

        // Restart Button
        Button(
            onClick = onRestart,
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