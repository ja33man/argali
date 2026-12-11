package com.example.tictactoe
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.testTag
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.TestTag
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.TextUnit

@Composable
fun TicTacToeScreen() {
    val gameState = remember { mutableStateOf(GameState.initial()) }
    val ai = remember { MinimaxAI() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Top
    ) {
        // Display status text
        Text(
            text = statusText(gameState.value),
            modifier = Modifier.testTag("status")
        )

        Spacer(modifier = Modifier.height(16.dp))

        // Display 3x3 grid
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            for (row in 0..2) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.Center
                ) {
                    for (col in 0..2) {
                        val position = Position(row * 3 + col)
                        val cellContent = gameState.value.board[position]
                        Box(
                            modifier = Modifier
                                .size(60.dp)
                                .background(Color.LightGray)
                                .border(1.dp, Color.Black)
                                .padding(16.dp)
                                .testTag("cell_${position.index}")
                                .then(if (cellContent == null && !gameState.value.isOver) Modifier.clickable {
                                    val newState = gameState.value.makeMove(position)
                                    if (newState != null) {
                                        gameState.value = newState
                                        if (!gameState.value.isOver) {
                                            val aiMove = ai.bestMove(gameState.value)
                                            if (aiMove != null) {
                                                val aiNewState = gameState.value.makeMove(aiMove)
                                                if (aiNewState != null) {
                                                    gameState.value = aiNewState
                                                }
                                            }
                                        }
                                    }
                                } else Modifier.none)
                        ) {
                            Text(
                                text = cellContent?.toString() ?: "",
                                fontSize = MaterialTheme.typography.headlineMedium.fontSize
                            )
                        }
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // Restart button
        Button(
            onClick = {
                gameState.value = GameState.initial()
            },
            modifier = Modifier.testTag("restart")
        ) {
            Text(text = "Restart")
        }
    }
}
}
}