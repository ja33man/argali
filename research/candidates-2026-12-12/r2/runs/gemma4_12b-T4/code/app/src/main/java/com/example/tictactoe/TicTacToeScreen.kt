package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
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
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineMedium
        )
        Spacer(modifier = Modifier.height(16.dp))
        
        // 3x3 Grid
        Column {
            for (row in 0..2) {
                Row {
                    for (col in 0..2) {
                        val index = row * 3 + col
                        val cellValue = state.board[Position(index)]
                        Box(
                            modifier = Modifier
                                .size(100.dp)
                                .testTag("cell_$index")
                                .padding(4.dp)
                                .clickable {
                                    if (!state.isOver && state.currentPlayer == Player.X) {
                                        val nextState = state.makeMove(Position(index))
                                        if (nextState != null) {
                                            state = nextState
                                            // AI move
                                            val aiMove = ai.bestMove(state)
                                            if (aiMove != null) {
                                                val finalState = state.makeMove(aiMove)
                                                if (finalState != null) {
                                                    state = finalState
                                                }
                                            }
                                        }
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = cellValue?.name ?: "",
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
