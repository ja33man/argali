package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI
import com.example.tictactoe.Status.statusText
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.example.tictactoe.Player
import com.example.tictactoe.Position
import com.example.tictactoe.Board

@Composable
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }
    val minimaxAI = remember { MinimaxAI() }

    Scaffold(
        topBar = {
            TopAppBar(title = { Text("Tic Tac Toe") })
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .padding(paddingValues)
                .fillMaxSize()
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            // Status Text
            Text(
                text = statusText(gameState),
                modifier = Modifier.testTag("status").padding(bottom = 24.dp),
                style = MaterialTheme.typography.headlineMedium
            )

            // Game Grid
            Column(
                modifier = Modifier.padding(16.dp)
            ) {
                for (i in 0 until 3) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceAround // Changed to SpaceAround to better fit 3 cells
                    ) {
                        for (j in 0 until 3) {
                            val index = i * 3 + j
                            val position = Position(index)
                            val cellValue = gameState.board.get(position)

                            // Determine if the cell is playable for X
                            val isPlayableForX = !gameState.isOver && gameState.currentPlayer == Player.X && cellValue == null

                            Cell(
                                value = cellValue?.name?.first() ?: "",
                                onClick = {
                                    if (isPlayableForX) {
                                        // 1. Human (X) moves
                                        val nextStateAfterX = gameState.makeMove(position)
                                        if (nextStateAfterX != null) {
                                            // 2. AI (O) moves
                                            val aiMove = minimaxAI.bestMove(nextStateAfterX)
                                            if (aiMove != null && !nextStateAfterX.isOver) {
                                                val finalState = nextStateAfterX.makeMove(aiMove)
                                                gameState = finalState!!
                                            } else {
                                                // AI couldn't move or game ended after X's move
                                                gameState = nextStateAfterX
                                            }
                                        }
                                    }
                                }
                                .testTag("cell_$index")
                                .padding(4.dp)
                                .clickable(enabled = isPlayableForX) {
                                    // onClick logic is self-contained above
                                }
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Restart Button
            Button(
                onClick = { gameState = GameState.initial() },
                modifier = Modifier.testTag("restart")
            ) {
                Text("Restart")
            }
        }
    }
}

@Composable
fun Cell(value: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Card(
        modifier = modifier
            .size(80.dp)
            .clickable(enabled = true) { onClick() }
            .border(BorderStroke(2.dp, MaterialTheme.colorScheme.primary)),
        shape = MaterialTheme.shapes.medium
    ) {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            Text(text = value, style = MaterialTheme.typography.displayLarge)
        }
    }
}