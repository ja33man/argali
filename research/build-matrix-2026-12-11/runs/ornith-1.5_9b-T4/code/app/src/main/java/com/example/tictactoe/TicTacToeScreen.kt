package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun TicTacToeScreen() {
    val state = remember { mutableStateOf(GameState.initial()) }

    val board = state.value.board

    Box(modifier = Modifier.fillMaxSize()) {
        for (index in 0 until 9) {
            val position = Position(index)
            val player = board[position]
            val canPlay = player == null && !state.value.isOver && state.value.currentPlayer == Player.X

            Box(
                modifier = Modifier
                    .padding(12.dp)
                    .size(96.dp)
                    .then(
                        if (canPlay) Modifier.clickable {
                            val nextMove = state.value.makeMove(position)
                            if (nextMove != null) {
                                val aiMove = MinimaxAI().bestMove(nextMove) ?: position
                                state.value = nextMove.makeMove(aiMove)
                            }
                        } else Modifier
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = player?.name ?: "",
                    fontSize = 48.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (player == Player.X) Color(0xFF1565C0) else Color(0xFFE53935),
                )
            }
        }
    }

    Text(
        text = statusText(state.value),
        modifier = Modifier
            .padding(8.dp)
            .align(Alignment.CenterHorizontally),
        fontSize = 24.sp,
        fontWeight = FontWeight.Bold,
    )

    Button(
        onClick = { state.value = GameState.initial() },
        modifier = Modifier
            .padding(8.dp)
            .align(Alignment.CenterHorizontally),
    ) {
        Text("Restart")
    }
}
