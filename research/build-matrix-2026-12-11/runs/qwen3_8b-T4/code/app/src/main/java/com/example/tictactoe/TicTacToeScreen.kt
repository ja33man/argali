package com.example.tictactoe

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.example.tictactoe.GameState
import com.example.tictactoe.Player
import androidx.compose.ui.test.junit4.createAndroidJUnitRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@Composable
fun TicTacToeScreen() {
    val state = remember { mutableStateOf(GameState.initial()) }
    TicTacToeScreenContent(state = state)
}

@Composable
fun TicTacToeScreenContent(state: MutableState<GameState>) {
    Column {
        // 3x3 grid of cells
        for (row in 0..2) {
            Row {
                for (col in 0..2) {
                    val index = row * 3 + col
                    val cell = state.value.board[Position(index)]
                    Text(
                        text = cell?.toString() ?: "",
                        modifier = Modifier
                            .background(Color.LightGray)
                            .padding(8.dp)
                            .clickable {
                                val newState = state.value.makeMove(Position(index))
                                if (newState != null) {
                                    state.value = newState
                                }
                            }
                            .testTag("cell_$index")
                    )
                }
            }
        }

        // Status text
        Text(
            text = statusText(state.value),
            modifier = Modifier.padding(16.dp)
                .testTag("status")
        )

        // Restart button
        Button(
            onClick = {
                state.value = GameState.initial()
            },
            modifier = Modifier.padding(16.dp)
                .testTag("restart")
        ) {
            Text("Restart")
        }
    }
}

@RunWith(AndroidJUnit4::class)
class TicTacToeScreenTest {
    @get:Rule
    val composeTestRule = createAndroidJUnitRule<TicTacToeScreen>()

    @Test
    fun testInitialScreen() {
        composeTestRule.setContent {
            TicTacToeScreen()
        }
        composeTestRule.onNodeWithText("Your turn").performClick()
    }
}