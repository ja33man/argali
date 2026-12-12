package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp

@Composable
fun TicTacToeScreen(
    onMove: (Position) -> Unit
) {
    var gameState by remember { mutableStateOf(GameState.initial()) }

    // Effect to handle AI move after human move
    LaunchedEffect(gameState) {
        if (gameState.currentPlayer == Player.O && !gameState.isOver) {
            val aiMove = MinimaxAI().bestMove(gameState)
            if (aiMove != null) {
                val nextState = gameState.makeMove(aiMove)
                if (nextState != null) {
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
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.Center
        ) {
            for (i in 0 until 9) {
                Cell(
                    index = i,
                    player = gameState.board.get(Position(i)),
                    onClick = {
                        if (gameState.currentPlayer == Player.X && !gameState.isOver) {
                            val nextState = gameState.makeMove(Position(i))
                            if (nextState != null) {
                                gameState = nextState
                                // Trigger AI move via LaunchedEffect
                            }
                        }
                    },
                    modifier = Modifier.testTag("cell_$i")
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
fun Cell(
    index: Int,
    player: Player?,
    onClick: () -> Unit,
    modifier: Modifier
) {
    val content = when (player) {
        Player.X -> "X"
        Player.O -> "O"
        else -> ""
    }

    Box(
        modifier = modifier
            .aspectRatio(1f)
            .clickable(enabled = player == null) { onClick() }
            .padding(4.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = content,
            fontSize = 48.sp
        )
    }
}