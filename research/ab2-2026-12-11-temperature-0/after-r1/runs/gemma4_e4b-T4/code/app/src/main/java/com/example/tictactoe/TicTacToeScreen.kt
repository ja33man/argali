package com.example.tictactoe

import com.example.tictactoe.GameState
import com.example.tictactoe.MinimaxAI
import com.example.tictactoe.Position
import com.example.tictactoe.Player

@Composable
fun TicTacToeScreen() {
    // State holds the current game state, initialized to the start state.
    var gameState by remember { mutableStateOf(GameState.initial()) }

    // Function to handle a cell tap
    val onCellClick: (Position) -> Unit = { position ->
        // Only proceed if the game is not over and it is X's turn
        if (!gameState.isOver && gameState.currentPlayer == Player.X) {
            // 1. X makes a move
            val nextStateX = gameState.makeMove(position)

            if (nextStateX != null) {
                // 2. Update state to X's move
                gameState = nextStateX

                // 3. If the game is not over after X's move, AI (O) plays
                if (!gameState.isOver) {
                    val ai = MinimaxAI()
                    val bestMoveO = ai.bestMove(gameState)

                    if (bestMoveO != null) {
                        // 4. AI makes a move
                        val nextStateO = gameState.makeMove(bestMoveO)
                        if (nextStateO != null) {
                            gameState = nextStateO
                        }
                    }
                }
            }
        }
    }

    // Function to handle restart
    val onRestart: () -> Unit = {
        gameState = GameState.initial()
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        // Status Text
        Text(
            text = statusText(gameState),
            modifier = Modifier.testTag("status")
        )

        Spacer(modifier = Modifier.height(24.dp))

        // Game Grid
        Column(
            modifier = Modifier.testTag("grid")
        ) {
            for (row in 0..2) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceAround
                ) {
                    for (col in 0..2) {
                        val index = row * 3 + col
                        val position = Position(index)
                        val cellContent = gameState.board.get(position)

                        // Cell Composable
                        Box(
                            modifier = Modifier
                                .size(80.dp)
                                .clickable { onCellClick(position) }
                                .testTag("cell_$index"),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(text = cellContent?.name ?: "", style = MaterialTheme.typography.headlineLarge)
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(32.dp))

        // Restart Button
        Button(
            onClick = onRestart,
            modifier = Modifier.testTag("restart")
        ) {
            Text("Restart")
        }
    }
}