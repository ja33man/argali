package com.example.tictactoe

import android.app.Activity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI
import com.example.tictactoe.Player
import com.example.tictactoe.Position
import com.example.tictactoe.statusText
import androidx.compose.ui.platform.LocalContext

@Composable
fun TicTacToeScreen() {
    val context = LocalContext.current
    var state by remember { mutableStateOf(GameState.initial()) }
    val ai = remember { MinimaxAI() }

    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
            style = MaterialTheme.typography.headlineMedium
        )
        Spacer(modifier = Modifier.height(16.dp))
        
        // 3x3 Grid
        Column(
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            for (row in 0..2) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    for (col in 0..2) {
                        val index = row * 3 + col
                        val pos = Position(index)
                        val cellValue = state.board[pos]
                        
                        Box(
                            modifier = Modifier
                                .size(96.dp)
                                .border(2.dp, MaterialTheme.colorScheme.outline)
                                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.3f))
                                .testTag("cell_$index")
                                .clickable {
                                    if (!state.isOver && state.currentPlayer == Player.X && state.board[pos] == null) {
                                        val newState = state.makeMove(pos)
                                        if (newState != null) {
                                            state = newState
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
                                text = cellValue?.toString() ?: "",
                                style = MaterialTheme.typography.displayLarge
                            )
                        }
                    }
                }
            }
        }
        
        Spacer(modifier = Modifier.height(16.dp))
        
        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Button(
                onClick = { state = GameState.initial() },
                modifier = Modifier.testTag("restart")
            ) {
                Text("Restart")
            }
                Button(
                    onClick = {
                        (context as? android.app.Activity)?.finish()
                    },
                    modifier = Modifier.testTag("exit")
                ) {
                    Text("Exit")
                }
        }
    }
}
