package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI
import com.example.tictactoe.Position
import com.example.tictactoe.Player
import com.example.tictactoe.statusText

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }
    val ai = remember { MinimaxAI() }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineMedium
        )

        Spacer(modifier = Modifier.height(16.dp))

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (row in 0..2) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (col in 0..2) {
                        val index = row * 3 + col
                        val cellValue = state.board[Position(index)]
                        Box(
                            modifier = Modifier
                                .size(80.dp)
                                .testTag("cell_$index")
                                .clickable {
                                    if (!state.isOver && state.currentPlayer == Player.X && state.board[Position(index)] == null) {
                                        val newState = state.makeMove(Position(index))
                                        if (newState != null) {
                                            state = newState
                                            if (!newState.isOver && newState.currentPlayer == Player.O) {
                                                val bestMove = ai.bestMove(newState)
                                                if (bestMove != null) {
                                                    state = newState.makeMove(bestMove)!!
                                                }
                                            }
                                        }
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = cellValue?.toString() ?: "",
                                style = MaterialTheme.typography.displayLarge
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        Button(
            onClick = { state = GameState.initial() },
            modifier = Modifier.testTag("restart")
        ) {
            Text("Restart")
        }
    }
}
