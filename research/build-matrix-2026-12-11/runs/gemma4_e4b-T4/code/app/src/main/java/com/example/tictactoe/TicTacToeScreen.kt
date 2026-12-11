package com.example.tictactoe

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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.graphics.Color

@Composable
fun TicTacToeScreen() {
    // Holds state as per contract
    var state by remember { mutableStateOf(GameState.initial()) }

    // Function to handle a move by X and subsequent AI move by O
    val handleMove: (Position) -> Unit = { position ->
        // 1. Human (X) move
        if (state.isOver || state.currentPlayer != Player.X) return@handleMove

        val nextStateAfterX = state.makeMove(position)
        if (nextStateAfterX != null) {
            state = nextStateAfterX
            
            // 2. AI (O) move if game is not over and it is O's turn
            if (!state.isOver && state.currentPlayer == Player.O) {
                // Use MinimaxAI to find the best move for O
                val aiMove = MinimaxAI().bestMove(state)
                if (aiMove != null) {
                    val finalStateAfterO = state.makeMove(aiMove)
                    if (finalStateAfterO != null) {
                        state = finalStateAfterO
                    }
                }
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(title = { Text("Tic-Tac-Toe") })
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .padding(paddingValues)
                .fillMaxSize()
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Status Text
            Text(
                text = statusText(state),
                modifier = Modifier.testTag("status"),
                style = MaterialTheme.typography.headlineMedium,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(24.dp))

            // Game Grid
            Column(
                modifier = Modifier.width(210.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                for (row in 0..2) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceAround
                    ) {
                        for (col in 0..2) {
                            val index = row * 3 + col
                            val position = Position(index)
                            
                            // Determine content based on current state
                            val content = when (state.board.get(position)) {
                                Player.X -> "X"
                                Player.O -> "O"
                                null -> ""
                            }

                            Card(
                                modifier = Modifier
                                    .padding(4.dp)
                                    .testTag("cell_$index")
                                    .aspectRatio(1f)
                                    // Only clickable if game is not over AND it is X's turn
                                    .clickable(enabled = !state.isOver && state.currentPlayer == Player.X) {
                                        handleMove(position)
                                    },
                                elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
                                border = BorderStroke(2.dp, MaterialTheme.colorScheme.outlineVariant)
                            ) {
                                Box(
                                    modifier = Modifier.fillMaxSize(),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = content,
                                        style = MaterialTheme.typography.displayMedium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            // Restart Button
            Button(
                onClick = {
                    state = GameState.initial()
                },
                modifier = Modifier.testTag("restart")
            ) {
                Text("Restart")
            }
        }
    }
}
