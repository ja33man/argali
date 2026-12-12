package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    val state = remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        // 3x3 grid of cells
        GridCells(state.value)

        Spacer(modifier = Modifier.height(16.dp))

        // Status text
        Text(
            text = statusText(state.value),
            modifier = Modifier.testTag("status")
        )

        Spacer(modifier = Modifier.height(16.dp))

        // Restart button
        Button(
            onClick = { state.value = GameState.initial() },
            modifier = Modifier.testTag("restart")
        ) {
            Text("Restart")
        }
    }
}

@Composable
private fun GridCells(state: GameState) {
    val board = state.board
    val currentPlayer = state.currentPlayer

    // Only allow moves when game is not over and it's X's turn (human)
    if (!state.isOver && currentPlayer == Player.X) {
        for (i in 0..8) {
            Box(
                modifier = Modifier
                    .width(64.dp)
                    .height(64.dp)
                    .padding(4.dp)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) {
                        if (!state.isOver && board[Position(i)] == null) {
                            // Human plays X
                            state.value = state.value.makeMove(Position(i))!!
                            // AI plays O
                            if (!state.value.isOver) {
                                val aiMove = MinimaxAI().bestMove(state.value)
                                if (aiMove != null) {
                                    state.value = state.value.makeMove(aiMove)!!
                                }
                            }
                        }
                    }
                    .testTag("cell_$i")
            ) {
                Text(
                    text = when (board[Position(i)]) {
                        Player.X -> "X"
                        Player.O -> "O"
                        null -> ""
                        else -> ""
                    },
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
    } else {
        // Show cells even when game is over or it's O's turn (but AI moves immediately)
        for (i in 0..8) {
            Box(
                modifier = Modifier
                    .width(64.dp)
                    .height(64.dp)
                    .padding(4.dp)
                    .testTag("cell_$i")
            ) {
                Text(
                    text = when (board[Position(i)]) {
                        Player.X -> "X"
                        Player.O -> "O"
                        null -> ""
                        else -> ""
                    },
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
    }
}
