package com.example.tictactoe

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = statusText(state),
            style = MaterialTheme.typography.titleLarge,
        )

        Row(
            modifier = Modifier.fillMaxSize(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            for (index in 0 until 9) {
                val symbol = state.board[Position(index)]?.name ?: ""
                val onClick: () -> Unit = {
                    if (!state.isOver && state.board[Position(index)] == null) {
                        val next = state.makeMove(Position(index))!!
                        state = next
                        if (!state.isOver) {
                            val aiMove = MinimaxAI().bestMove(state)
                            if (aiMove != null) {
                                val aiNext = state.makeMove(aiMove)!!
                                state = aiNext
                            }
                        }
                    }
                }
                Cell(
                    symbol = symbol,
                    onClick = onClick,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        Button(onClick = { state = GameState.initial() }) {
            Text("Restart")
        }
    }
}

@Composable
private fun Cell(
    symbol: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(8.dp)
    androidx.compose.foundation.layout.Box(
        modifier = modifier
            .fillMaxSize()
            .background(Color.White, shape),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = symbol,
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 28.sp),
        )
    }
}
