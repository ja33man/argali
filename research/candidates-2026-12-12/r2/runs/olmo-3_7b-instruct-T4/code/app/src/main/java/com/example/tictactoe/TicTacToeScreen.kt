package com.example.tictactoe

import androidx.compose.foundation.layout*
import androidx.compose.material3.*
import androidx.compose.runtime*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform*
import androidx.compose.ui.text.Text
import androidx.lifecycle.viewmodel.compose.viewModel

// Minimal ViewModel for game state
class TicTacToeScreenStateViewModel : ViewModel() {
    var state by mutableStateOf<GameState>(GameState.initial())

    fun applyMove(index: Int, player: Player) {
        val newGameState = state.makeMove(Position(index))
        state = newGameState
    }

    fun resetGame() {
        state = GameState.initial()
    }
}

@Composable
fun TicTacToeScreen() {
    val gameViewModel: TicTacToeScreenStateViewModel = viewModel()
    val state = gameViewModel.state

    val board = state.board
    val currentPlayer = state.currentPlayer
    val isGameOver = state.isOver

    // Status text
    Text(
        text = Status.statusText(state),
        modifier = Modifier
            .padding(16.dp)
            .background(Color.DKGRAY)
            .border(1.dp, Color.LightGray)
            .testTag("status")
    )

    // 3x3 grid
    val indices = 0..8
    Row(modifier = Modifier
        .columnCount(3)
        .padding(8.dp)
    ) { index in indices.grouped(3) {
        Row(modifier = Modifier
            .height(60.dp)
            .weight(1f)
            .testTag("cell_$index").padding(8.dp)
        ) {
            val cellIndex = index
            val player = board.cells[cellIndex]
            Column(modifier = Modifier
                .height(60.dp)
                .weight(1f)
                .clickable { index 
                    if (!isGameOver && currentPlayer == Player.X) {
                        // Human move (X)
                        gameViewModel.applyMove(index, currentPlayer)
                    }
                }
            ) {
                Text(
                    text = if (player != null) player.name else "",
                    modifier = Modifier
                        .padding(8.dp)
                        .backgroundIfColorable(Color.White)
                        .border(1.dp, Color.LightGray)
                )
            }
        }
    }
}

// Restart button (if not over)
if (!isGameOver) {
    Button(
        onClick = { gameViewModel.resetGame() },
        modifier = Modifier
            .padding(16.dp)
            .testTag("restart")
    ) {
        Text("Restart")
    }
}
