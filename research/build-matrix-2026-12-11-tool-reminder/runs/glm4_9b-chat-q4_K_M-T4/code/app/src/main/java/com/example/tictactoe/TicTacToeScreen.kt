package com.example.tictactoe

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.Button
import androidx.compose.material.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen(gameState: GameState) {
    Column(modifier = Modifier.fillMaxSize()) {
        // 3x3 grid of cells
        for (index in 0 until 9) {
            Box(
                modifier = Modifier
                    .size(100.dp)
                    .testTag("cell_$index")
            ) {
                Text(
                    text = gameState.board.get(Position(index))?.toString() ?: "",
                    modifier = Modifier.align(Alignment.Center)
                )
            }
        }

        // Status Text
        Text(
            text = statusText(gameState),
            modifier = Modifier.testTag("status")
        )

        // Restart Button
        Button(
            onClick = { /* Restart logic goes here */ },
            modifier = Modifier.testTag("restart")
        ) {
            Text("Restart")
        }
    }
}
