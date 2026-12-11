package com.example.tictactoe

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.test.testTag
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun TicTacToeScreen() {
    val gameState = remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp)
    ) {
        Box(
            modifier = Modifier
                .aspectRatio(1f)
                .fillMaxSize()
        ) {
            for (i in 0 until 3) {
                Row {
                    for (j in 0 until 3) {
                        val position = Position(i * 3 + j)
                        val cellText = when (gameState.value.board[position]) {
                            Player.X -> "X"
                            Player.O -> "O"
                            else -> ""
                        }

                        BasicText(
                            text = cellText,
                            modifier = Modifier
                                .size(80.dp)
                                .testTag("cell_$position")
                        )
                    }
                }
            }
        }

        Text(
            text = statusText(gameState.value),
            modifier = Modifier
                .padding(16.dp)
                .testTag("status")
        )

        Button(
            onClick = {
                gameState.value = GameState.initial()
            },
            modifier = Modifier
                .padding(16.dp)
                .testTag("restart")
        ) {
            Text("Restart")
        }
    }
}

@Preview(showBackground = true)
@Composable
fun DefaultPreview() {
    MaterialTheme {
        TicTacToeScreen()
    }
}