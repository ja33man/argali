# Contract: ui

Jetpack Compose screen: the human is X, the CPU (MinimaxAI) answers as O right after each human move.

## Interface
### `@Composable fun TicTacToeScreen()` (function)
Holds state with remember { mutableStateOf(GameState.initial()) }. Shows a 3x3 grid of cells (Modifier.testTag("cell_$index"), text "X", "O" or ""), a status Text (testTag "status") and a Button "Restart" (testTag "restart"). Tapping an empty cell while the game is not over and it is X's turn plays it, then, if the game is not over, plays MinimaxAI().bestMove for O.

### `fun statusText(state: GameState): String` (function)
Pure: "X wins", "O wins", "Draw", or "Your turn" while the game goes on.

### `class MainActivity : ComponentActivity()` (class)
onCreate calls setContent { MaterialTheme { TicTacToeScreen() } }.

## Examples
```
statusText(GameState.initial()) == "Your turn"
```
```
Tap cell_0: cell_0 shows "X" and cell_4 shows "O" (the AI answer)
```
```
Tap restart: all cells show "" and status is "Your turn"
```

## Notes
statusText is plain Kotlin (put it in Status.kt) and gets a JVM unit test. No androidTest: the screen is checked on the device.
