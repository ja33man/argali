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
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }
    val minimaxAI = remember { MinimaxAI() }

    // Function to handle a cell click (X's move)
    val onCellClick: (Position) -> Unit = { position ->
        if (!gameState.isOver && gameState.currentPlayer == Player.X) {
            // 1. X plays
            var nextState = gameState.makeMove(position)
            
            if (nextState != null && !nextState.isOver) {
                // 2. AI (O) plays immediately if game is not over
                val aiMovePosition = minimaxAI.bestMove(nextState)
                
                if (aiMovePosition != null) {
                    nextState = nextState.makeMove(aiMovePosition)
                }
            }
            
            // Update state with the final result (whether X moved, AI moved, or game ended)
            gameState = nextState ?: gameState // Should not be null if X's move was valid, but safe fallback
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(title = { Text("Tic Tac Toe") })
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .padding(paddingValues)
                .fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            // Status Text
            Text(
                text = statusText(gameState),
                modifier = Modifier.testTag("status")
            )
            Spacer(modifier = Modifier.height(16.dp))

            // 3x3 Grid
            Column(
                modifier = Modifier.padding(16.dp)
            ) {
                for (row in 0..2) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly
                    ) {
                        for (col in 0..2) {
                            val index = row * 3 + col
                            val position = Position(index)
                            val cellPlayer = gameState.board[position]
                            
                            // Cell display
                            Box(
                                modifier = Modifier
                                    .aspectRatio(1f)
                                    .clickable { onCellClick(position) }
                                    .testTag("cell_$index")
                                    .padding(2.dp)
                                ,
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = cellPlayer?.name?.first().toString() ?: "",
                                    style = MaterialTheme.typography.displayLarge
                                )
                            }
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
fun statusText(state: GameState): String {
    // Use the functional version defined in Status.kt for testing compatibility
    return com.example.tictactoe.statusText(state)
}