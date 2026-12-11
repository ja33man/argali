package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.testTag
import com.example.tictactoe.Position

@Composable
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center
    ) {
        Text(
            text = statusText(gameState),
            modifier = Modifier.testTag("status"),
            textAlign = TextAlign.Center
        )

        val cells = gameState.board.cells

        for (idx in cells.indices) {
            val cell = cells[idx]
            val label = if (cell == Player.X) "X" else if (cell == Player.O) "O" else ""

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clickable {
                        if (gameState.currentPlayer == Player.X && !gameState.isOver) {
                            val newState = gameState.makeMove(Position(idx))
                            if (newState != null) {
                                val aiMove = MinimaxAI().bestMove(newState)
                                val nextState = if (aiMove != null) {
                                    newState.makeMove(Position(aiMove))
                                } else {
                                    newState
                                }
                                gameState = nextState ?: newState
                            }
                        }
                    }
                    .padding(4.dp)
            ) {
                Text(
                    text = label,
                    modifier = Modifier.testTag("cell_$idx")
                )
            }
        }

        Button(onClick = { gameState = GameState.initial() },
            modifier = Modifier.testTag("restart")) {
            Text("Restart")
        }
    }
}
