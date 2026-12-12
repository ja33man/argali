package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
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

        LazyVerticalGrid(
            columns = GridCells.Fixed(3),
            modifier = Modifier.width(300.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            itemsIndexed(state.board.cells) { index, cell ->
                val position = Position(index)
                val displayText = cell?.toString() ?: ""
                Surface(
                    modifier = Modifier
                        .size(80.dp)
                        .testTag("cell_${position.index}")
                        .clickable {
                            if (!state.isOver && state.currentPlayer == Player.X) {
                                val next = state.makeMove(position)
                                if (next != null) {
                                    state = next
                                    val aiNext = MinimaxAI().bestMove(state)
                                    if (aiNext != null) {
                                        state = state.makeMove(aiNext)!!
                                    }
                                }
                            }
                        },
                ) {
                    Text(
                        text = displayText,
                        style = MaterialTheme.typography.headlineMedium,
                    )
                }
            }
        }

        Button(
            onClick = {
                state = GameState.initial()
            },
            modifier = Modifier
                .padding(top = 16.dp)
                .testTag("restart"),
        ) {
            Text("Restart")
        }
    }
}
