package com.example.tictactoe

import android.content.res.Configuration
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import com.example.tictactoe.MinimaxAI

class MainActivityView : AndroidView({ view ->
    val activity = view.context as ComponentActivity
    WindowCompat.setDecorFitsSystemWindows(activity, true)
    view.setOnConfigurationChanged {
        if (view.context is ComponentActivity) {
            val a = view.context as ComponentActivity
            a.onConfigurationChanged(Configuration(it))
        }
    }
}) {
    override fun provider = LocalView.current

    @Composable
    override fun content() {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = Color(0xFF12243A)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center
            ) {
                Text(
                    text = statusText(state.value),
                    style = TextStyle(
                        color = Color.White,
                        fontSize = 24.sp,
                        textAlign = TextAlign.Center
                    )
                )
                Spacer(modifier = Modifier.height(16.dp))
                Grid3x3(state = state)
                Spacer(modifier = Modifier.height(16.dp))
                RestartButton(state = state)
            }
        }
    }
}

@Composable
private var state = remember { mutableStateOf(GameState.initial()) }

@Composable
private fun TicTacToeScreen() {
    val current = state.value
    val cells = listOf(
        listOf(0, 1, 2),
        listOf(3, 4, 5),
        listOf(6, 7, 8)
    )

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = Color(0xFF12243A)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center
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
    for (index in 0 until 9) {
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