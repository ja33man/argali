package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    val state by remember {
        mutableStateOf(GameState.initial())
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = statusText(state),
            style = MaterialTheme.typography.headlineSmall,
        )

        Spacer(Modifier.height(16.dp))

        for (index in 0..8) {
            val player = state.board[index]
            val text = when (player) {
                Player.X -> "X"
                Player.O -> "O"
                null -> ""
            }
            Surface(
                modifier = Modifier
                    .size(72.dp)
                    .padding(4.dp)
                    .clickable {
                        if (!state.isOver) {
                            val pos = Position(index)
                            state = state.makeMove(pos) ?: return@clickable
                            val aiMove = MinimaxAI().bestMove(state)
                            if (aiMove != null) {
                                state = state.makeMove(aiMove) ?: return@clickable
                            }
                        }
                    }
                    .semantics { contentDescription = "cell_$index" },
                shape = CircleShape,
            ) {
                if (text != "") {
                    Text(
                        text = text,
                        style = MaterialTheme.typography.displayMedium,
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(8.dp),
                    )
                }
            }
        }

        Button(onClick = { state = GameState.initial() }) {
            Text("Restart")
        }
    }
}
