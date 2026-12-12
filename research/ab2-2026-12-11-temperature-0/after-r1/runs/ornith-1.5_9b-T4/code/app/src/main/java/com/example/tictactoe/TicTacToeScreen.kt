package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

/**
 * Tic-tac-toe screen: the human plays X, the CPU (MinimaxAI) answers as O.
 */
@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineSmall,
        )

        val board = state.board

        // 3x3 grid of cells.
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            for (col in 0 until 3) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (row in 0 until 3) {
                        val index = col * 3 + row
                        val player = board[Position(index)]

                        Box(
                            modifier = Modifier
                                .size(72.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    val next = state.makeMove(Position(index))
                                    if (next != null) {
                                        state = next
                                        val aiMove = MinimaxAI().bestMove(state)
                                        if (aiMove != null) {
                                            state = state.makeMove(aiMove) ?: state
                                        }
                                    }
                                }
                                .testTag("cell_$index"),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = player?.toString().orEmpty(),
                                style = MaterialTheme.typography.bodyLarge,
                                color = if (player == Player.X) Color(0xFF1565C0) else Color(0xFFE53935),
                            )
                        }
                    }
                }
            }
        }

        Button(
            onClick = { state = GameState.initial() },
            modifier = Modifier.testTag("restart"),
        ) {
            Text("Restart")
        }
    }
}
