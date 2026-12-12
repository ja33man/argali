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
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.ui.tooling.preview.PreviewParameterProvider
import androidx.compose.ui.unit.sp
import com.example.tictactoe.statusText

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
            } else {
                // X made a move, now AI (O) responds
                val aiMove = minimaxAI.bestMove(nextState)
                if (aiMove != null) {
                    val finalState = nextState.makeMove(aiMove)
                    gameState = finalState
                } else {
                    // Should not happen if nextState is not over, but update state just in case
                    gameState = nextState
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
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineMedium
        )

        // Game Grid
        Column(
            modifier = Modifier.padding(16.dp)
        ) {
            for (i in 0 until 9) {
                val cellContent = gameState.board.get(Position(i))?.name ?: ""
                val isOccupied = gameState.board.get(Position(i)) != null

                Cell(
                    index = i,
                    content = cellContent,
                    onClick = { onCellClick(i) },
                    isOccupied = isOccupied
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

@Composable
fun Cell(index: Int, content: String, onClick: () -> Unit, isOccupied: Boolean) {
    Card(
        modifier = Modifier
            .padding(4.dp)
            .aspectRatio(1f)
            .clickable(enabled = !isOccupied) { onClick() }
            .testTag("cell_$index"),
        border = BorderStroke(2.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = content,
                style = MaterialTheme.typography.headlineLarge,
                textAlign = TextAlign.Center
            )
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