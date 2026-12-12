package com.example.tictactoe

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.interaction.MutableInteractionSource

@Composable
fun TicTacToeScreen() {
    var state by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = statusText(state),
            modifier = Modifier.testTag("status"),
            fontSize = 24.sp,
        )

        Column(
            modifier = Modifier.fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            repeat(9) { index ->
                val position = Position(index)
                val player = state.board[position]
                val symbol = when (player) {
                    Player.X -> "X"
                    Player.O -> "O"
                    null -> ""
                }
                val enabled = !state.isOver && state.currentPlayer == Player.X && player == null

                val onClick: () -> Unit = {
                    val next = state.makeMove(position)
                    if (next != null) {
                        val aiMove = MinimaxAI().bestMove(next)
                        val afterAi = if (aiMove != null) next.makeMove(aiMove) else next
                        state = afterAi ?: next
                    }
                }

                val cellModifier = Modifier
                    .size(72.dp)
                    .testTag("cell_$index")
                    .selectable(
                        selected = false,
                        interactionSource = MutableInteractionSource(),
                        indication = null,
                        onClick = onClick,
                    )

                Text(
                    text = symbol,
                    modifier = cellModifier,
                    fontSize = 48.sp,
                )
            }
        }

        Button(
            onClick = { state = GameState.initial() },
            modifier = Modifier.testTag("restart"),
        ) {
            Text("Restart")
        }
    }
}
