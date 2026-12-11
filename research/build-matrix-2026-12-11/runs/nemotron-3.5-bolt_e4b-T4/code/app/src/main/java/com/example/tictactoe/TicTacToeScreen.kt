package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen(
    gameState: GameState = GameState.initial(),
    onMove: (Position) -> Unit
) {
    var state by remember { mutableStateOf(gameState) }

    // Handle restart
    val onRestart: () -> Unit = {
        state = GameState.initial()
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceAround
    ) {
        // Status Text
        Text(text = statusText(state), modifier = Modifier.testTag("status"))

        // Game Grid
        Column(modifier = Modifier.padding(16.dp)) {
            for (i in 0..2) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                    for (j in 0..2) {
                        val index = i * 3 + j
                        val position = Position(index)
                        val cellContent = state.board.get(position)?.toString() ?: ""
                        
                        Text(
                            text = cellContent,
                            modifier = Modifier
                                .weight(1f)
                                .padding(4.dp)
                                .testTag("cell_$index")
                                .clickable(
                                    enabled = state.currentPlayer == Player.X && !state.isOver,
                                    onClick = { onMove(position) }
                                )
                        )
                    }
                }
            }
        }

        // Restart Button
        Button(onClick = onRestart, modifier = Modifier.testTag("restart")) {
            Text("Restart")
        }
    }
}

// Helper function to wrap state logic for simple consumption in Compose, mimicking state management approach.
@Composable
fun TicTacToeScreenWrapper() {
    var state by remember { mutableStateOf(GameState.initial()) }

    val onMove: (Position) -> Unit = { position ->
        val nextState = state.makeMove(position)
        if (nextState != null) {
            state = nextState
        }
    }

    TicTacToeScreen(gameState = state, onMove = onMove)
}