package com.example.tictactoe

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }
    val ai = remember { MinimaxAI() }

    fun play(index: Int) {
        if (state.isOver || state.currentPlayer != Player.X) return
        val afterHuman = state.makeMove(Position(index)) ?: return
        state = if (afterHuman.isOver) afterHuman else ai.bestMove(afterHuman)?.let { afterHuman.makeMove(it) } ?: afterHuman
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Text(statusText(state), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.testTag("status"))
        for (row in 0..2) {
            Row {
                for (col in 0..2) {
                    val index = row * 3 + col
                    val mark = when (state.board[Position(index)]) {
                        Player.X -> "X"
                        Player.O -> "O"
                        null -> ""
                    }
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(96.dp)
                            .border(1.dp, Color.Gray)
                            .testTag("cell_$index")
                            .clickable { play(index) },
                    ) {
                        Text(mark, style = MaterialTheme.typography.displayMedium)
                    }
                }
            }
        }
        Button(onClick = { state = GameState.initial() }, modifier = Modifier.testTag("restart")) {
            Text("Restart")
        }
    }
}
