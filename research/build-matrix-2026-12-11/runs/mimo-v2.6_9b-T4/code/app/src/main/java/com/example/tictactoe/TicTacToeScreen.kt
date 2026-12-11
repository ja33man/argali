package com.example.tictactoe

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                TicTacToeScreen()
            }
        }
    }
}

@Composable
fun TicTacToeScreen() {
    val state = remember { mutableStateOf(GameState.initial()) }
    val current = state.value

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = Color(0xFF12243A)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = statusText(current),
                style = TextStyle(color = Color.White, fontSize = 24.sp)
            )
            Spacer(modifier = Modifier.height(16.dp))

            Grid3x3(state = state)
            Spacer(modifier = Modifier.height(16.dp))
            RestartButton(state = state)
        }
    }
}

@Composable
private fun Grid3x3(state: androidx.compose.runtime.State<GameState>) {
    val current = state.value
    val cells = listOf(
        listOf(0, 1, 2),
        listOf(3, 4, 5),
        listOf(6, 7, 8)
    )

    for (row in 0 until 3) {
        for (col in 0 until 3) {
            val index = row * 3 + col
            val player = current.board.cells[index]

            Box(
                modifier = Modifier
                    .padding(4.dp)
                    .size(72.dp)
                    .clip(CircleShape)
                    .background(
                        color = if (player != null) Color(0xFF1E3A5F) else Color.Transparent
                    )
                    .clickable {
                        if (!current.isOver && current.currentPlayer == Player.X) {
                            val moved = current.makeMove(Position(index))
                            if (moved != null) state.value = moved
                        }
                    }
            ) {
                Text(
                    text = when (player) {
                        Player.X -> "X"
                        Player.O -> "O"
                        null -> ""
                    },
                    style = TextStyle(color = Color.White, fontSize = 40.sp)
                )
            }
        }
    }
}

@Composable
private fun RestartButton(state: androidx.compose.runtime.State<GameState>) {
    Button(
        onClick = { state.value = GameState.initial() },
        modifier = Modifier
            .align(Alignment.CenterHorizontally)
            .height(56.dp)
            .padding(horizontal = 24.dp)
            .clip(CircleShape)
            .background(color = Color(0xFF2E5C8A))
    ) {
        Text(
            text = "Restart",
            style = TextStyle(color = Color.White, fontSize = 18.sp)
        )
    }
}