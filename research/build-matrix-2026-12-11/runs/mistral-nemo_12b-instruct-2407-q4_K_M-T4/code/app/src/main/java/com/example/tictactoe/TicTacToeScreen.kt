package com.example.tictactoe

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.Button
import androidx.compose.material.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.testTag
import androidx.compose.ui.unit.dp

@Composable
fun TicTacToeScreen() {
    var gameState by remember { mutableStateOf(GameState.initial()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = statusText(gameState),
            modifier = Modifier.testTag("status")
        )

        TicTacToeGrid(
            cells = gameState.board.cells,
            onCellClick = { position ->
                if (gameState.currentPlayer == Player.X && gameState.board[position] == null) {
                    gameState = gameState.makeMove(position) ?: gameState
                    if (gameState.currentPlayer == Player.O && !gameState.isOver) {
                        val aiMove = MinimaxAI().bestMove(gameState)
                        if (aiMove != null) {
                            gameState = gameState.makeMove(aiMove) ?: gameState
                        }
                    }
                }
            }
        )

        Button(
            onClick = { gameState = GameState.initial() },
            modifier = Modifier.testTag("restart")
        ) {
            Text(text = "Restart")
        }
    }

@Composable
fun TicTacToeGrid(
    cells: List<Player?>,
    onCellClick: (Position) -> Unit
) {
    Column {
        for (i in 0 until 9 step 3) {
            Row(
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                contentPadding = PaddingValues(horizontal = 16.dp)
            ) {
                for (j in i until i + 3) {
                    val cell = cells[j]
                    val player = cell ?: Player.EMPTY

                    Text(
                        text = player.toString(),
                        modifier = Modifier
                            .size(50.dp)
                            .clickable { onCellClick(Position(j)) }
                            .testTag("cell_$j"),
                        color = when (player) {
                            Player.X -> androidx.compose.ui.graphics.Color.Green
                            Player.O -> androidx.compose.ui.graphics.Color.Red
                            Player.EMPTY -> androidx.compose.ui.graphics.Color.LightGray
                        }
                    )
                }
            }
            Spacer(modifier = Modifier.size(8.dp))
        }
    }
}

enum class Player { X, O, EMPTY }
