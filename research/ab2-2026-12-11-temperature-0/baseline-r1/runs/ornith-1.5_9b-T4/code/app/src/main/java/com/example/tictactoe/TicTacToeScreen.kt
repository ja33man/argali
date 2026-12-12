package com.example.tictactoe

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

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
            style = MaterialTheme.typography.headlineSmall,
            textAlign = TextAlign.Center,
        )

        val lines = listOf(
            listOf(0, 1, 2),
            listOf(3, 4, 5),
            listOf(6, 7, 8),
        )

        for (row in lines) {
            Row(modifier = Modifier.padding(vertical = 4.dp)) {
                for (index in row) {
                    val position = Position(index)
                    val player = state.board.cells[position.index]
                    val canPlay = !state.isOver && state.currentPlayer == Player.X && player == null
                    Box(
                        modifier = Modifier
                            .width(100.dp)
                            .height(100.dp)
                            .background(MaterialTheme.colorScheme.surface, CircleShape)
                            .testTag("cell_$index")
                            .clickable(enabled = canPlay) {
                                state = state.makeMove(position) ?: state
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = player?.name ?: "",
                            style = MaterialTheme.typography.displayMedium,
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Button(onClick = { state = GameState.initial() }) {
            Text("Restart")
        }
    }
}
