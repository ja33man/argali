package com.example.tictactoe

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import java.util.concurrent.atomic.AtomicBoolean

@Composable
fun TicTacToeScreen(
    game: GameState = GameState.initial(),
    onMove: (Position) -> Unit,
    onRestart: () -> Unit
) {
    var gameState by remember { mutableStateOf(game) }

    LaunchedEffect(gameState) {
        if (gameState.isOver) {
            // UI logic handles display, no action needed here based on contract,
            // but for completeness/safety, if we wanted to signal an external view model, we would.
        }
    }

    // Handle AI move if it's O's turn and it's not the initial state
    LaunchedEffect(gameState) {
        if (gameState.currentPlayer == Player.O && !gameState.isOver && gameState.board.emptyPositions().isNotEmpty()) {
            // Assuming MinimaxAI is available and stateless, we call bestMove
            val ai = MinimaxAI()
            val move = ai.bestMove(gameState)
            if (move != null) {
                gameState = gameState.makeMove(move) ?: gameState
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(title = { Text("Tic Tac Toe") })
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            // Status Text
            Text(
                text = statusText(gameState),
                modifier = Modifier.testTag("status"),
                style = MaterialTheme.typography.headlineMedium
            )

            // Game Grid
            Column(
                modifier = Modifier.size(300.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                for (i in 0..2) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceAround
                    ) {
                        for (j in 0..2) {
                            val index = i * 3 + j
                            val position = Position(index)
                            val cellPlayer = gameState.board.get(position)
                            val cellText = cellPlayer?.name?.take(1)?.toString() ?: ""

                            val isEnabled = !gameState.isOver && gameState.currentPlayer == Player.X && cellPlayer == null

                            val cellModifier = Modifier
                                .padding(4.dp)
                                .testTag("cell_$index")
                                .clickable(enabled = isEnabled) {
                                    // Human move (X)
                                    gameState = gameState.makeMove(position) ?: gameState
                                }

                            Card(
                                modifier = cellModifier,
                                border = BorderStroke(2.dp, MaterialTheme.colorScheme.primary)
                            ) {
                                Box(
                                    contentAlignment = Alignment.Center,
                                    modifier = Modifier.fillMaxSize()
                                ) {
                                    Text(text = cellText, style = MaterialTheme.typography.displayLarge)
                                }
                            }
                        }
                    }
                }
            }

            // Restart Button
            Button(
                onClick = {
                    // For simplicity in this Composable implementation, we trigger the restart 
                    // by calling the callback provided in the signature, which resets state externally.
                    onRestart()
                },
                modifier = Modifier.testTag("restart")
            ) {
                Text("Restart")
            }
        }
    }
}

// Wrapper to handle state management required by the original contract description
@Composable
fun TicTacToeScreenWrapper(): GameState {
    var gameState by remember { mutableStateOf(GameState.initial()) }

    val handleMove: (Position) -> Unit = { position ->
        if (gameState.currentPlayer == Player.X && gameState.board.get(position) == null && !gameState.isOver) {
            val nextState = gameState.makeMove(position)
            if (nextState != null) {
                gameState = nextState
            }
        }
    }

    val handleRestart: () -> Unit = {
        gameState = GameState.initial()
    }

    // AI turn handling logic replicated here to fulfill the contract: 
    // "Tapping an empty cell while the game is not over and it is X's turn plays it, 
    // then, if the game is not over, plays MinimaxAI().bestMove for O."
    LaunchedEffect(gameState) {
        if (gameState.currentPlayer == Player.O && !gameState.isOver && gameState.board.emptyPositions().isNotEmpty()) {
            val ai = MinimaxAI()
            val move = ai.bestMove(gameState)
            if (move != null) {
                val nextState = gameState.makeMove(move)
                if (nextState != null) {
                    gameState = nextState
                }
            }
        }
    }

    TicTacToeScreen(
        game = gameState,
        onMove = handleMove,
        onRestart = handleRestart
    )
    return gameState // Return state implicitly for use in MainActivity
}
