package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineSmall,
        )

        Spacer(modifier = Modifier.height(16.dp))

        for (i in 0 until 9) {
            val position = Position(i)
            val player = state.board[position]

            val symbol = when (player) {
                Player.X -> "X"
                Player.O -> "O"
                null -> ""
            }

            Box(
                modifier = Modifier
                    .testTag("cell_$i")
                    .size(72.dp)
                    .clickable {
                        if (!state.isOver) {
                            state = state.makeMove(position) ?: state
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = symbol,
                    style = MaterialTheme.typography.titleLarge,
                    color = if (player == Player.X) Color.Blue else Color.Red,
                )
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Button(
            onClick = { state = GameState.initial() },
            modifier = Modifier
                .testTag("restart")
                .fillMaxWidth(),
        ) {
            Text("Restart")
        }
    }
}
