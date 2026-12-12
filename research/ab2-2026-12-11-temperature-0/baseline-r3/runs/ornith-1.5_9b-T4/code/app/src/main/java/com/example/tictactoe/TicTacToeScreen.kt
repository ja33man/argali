package com.example.tictactoe

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        val status = statusText(state)
        Text(
            text = status,
            modifier = Modifier.padding(bottom = 16.dp),
            textAlign = TextAlign.Center
        )

        val positions = (0 until 9).map { Position(it) }
        Row(
            modifier = Modifier.fillMaxSize(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            for (row in 0 until 3) {
                Row(
                    modifier = Modifier.fillMaxSize(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    for (col in 0 until 3) {
                        val index = row * 3 + col
                        val position = Position(index)
                        val player = state.board[position]
                        val clickable = !state.isOver && state.currentPlayer == Player.X && player == null
                        val mark = if (player == null) "X" else player.name
                        val color = if (player == Player.X) androidx.compose.ui.graphics.Color(0xFF0000FF)
                        else if (player == Player.O) androidx.compose.ui.graphics.Color(0xFFFF0000)
                        else null

                        Text(
                            text = mark,
                            modifier = Modifier
                                .size(48.dp)
                                .padding(8.dp)
                                .then(
                                    if (clickable) Modifier.clickable {
                                        val next = state.makeMove(position)
                                        if (next != null) {
                                            val aiMove = MinimaxAI().bestMove(next)
                                            if (aiMove != null) {
                                                state = state.makeMove(aiMove) ?: state
                                            }
                                        }
                                    } else Modifier
                                ),
                            textAlign = TextAlign.Center
                        )
                    }
                }
            }
        }

        Button(
            onClick = { state = GameState.initial() },
            modifier = Modifier.padding(top = 16.dp)
        ) {
            Text("Restart")
        }
    }
}
