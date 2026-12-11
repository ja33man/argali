package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .testTag("board")
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
        )

        val board = state.board

        Column(
            modifier = Modifier
                .width(300.dp)
                .height(300.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(modifier = Modifier.weight(1f)) {
                Cell(
                    player = board[Position(0)],
                    index = 0,
                    state = state,
                    onClick = { state = state.makeMove(Position(0)) ?: state },
                )
                Cell(
                    player = board[Position(1)],
                    index = 1,
                    state = state,
                    onClick = { state = state.makeMove(Position(1)) ?: state },
                )
                Cell(
                    player = board[Position(2)],
                    index = 2,
                    state = state,
                    onClick = { state = state.makeMove(Position(2)) ?: state },
                )
            }
            Row(modifier = Modifier.weight(1f)) {
                Cell(
                    player = board[Position(3)],
                    index = 3,
                    state = state,
                    onClick = { state = state.makeMove(Position(3)) ?: state },
                )
                Cell(
                    player = board[Position(4)],
                    index = 4,
                    state = state,
                    onClick = { state = state.makeMove(Position(4)) ?: state },
                )
                Cell(
                    player = board[Position(5)],
                    index = 5,
                    state = state,
                    onClick = { state = state.makeMove(Position(5)) ?: state },
                )
            }
            Row(modifier = Modifier.weight(1f)) {
                Cell(
                    player = board[Position(6)],
                    index = 6,
                    state = state,
                    onClick = { state = state.makeMove(Position(6)) ?: state },
                )
                Cell(
                    player = board[Position(7)],
                    index = 7,
                    state = state,
                    onClick = { state = state.makeMove(Position(7)) ?: state },
                )
                Cell(
                    player = board[Position(8)],
                    index = 8,
                    state = state,
                    onClick = { state = state.makeMove(Position(8)) ?: state },
                )
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Button(
            onClick = { state = GameState.initial() },
            modifier = Modifier.testTag("restart"),
        ) {
            Text("Restart")
        }
    }
}

@Composable
private fun Cell(
    player: Player?,
    index: Int,
    state: GameState,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(100.dp)
            .clickable(enabled = player == null && !state.isOver, onClick = onClick)
            .testTag("cell_$index"),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = when (player) {
                Player.X -> "X"
                Player.O -> "O"
                null -> ""
            },
            style = MaterialTheme.typography.bodyLarge,
        )
    }
}
