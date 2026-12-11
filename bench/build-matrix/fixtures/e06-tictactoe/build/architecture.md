# Architecture

Modular Tic-Tac-Toe app (Kotlin, Jetpack Compose, single app module) where human X plays unbeatable Minimax O. Logical modules live in one package: game_state (Board/GameState with makeMove validation and WIN/DRAW/NONE terminal result), minimax_ai (bestMove(state): Position with -1/0/1 scoring plus an unbeatability scenario harness), and ui (@Composable MainScreen/GameUI board, win message, restart). Build files are unchanged per the android-compose template; modules are snake_case logical groupings. F4 unit tests and AC3 UI rendering are now explicitly covered by the modules.

## Stack
- Language: kotlin
- Frameworks: jetpack-compose, androidx-core, material3
- Tests: junit4
- Run: `./gradlew assembleDebug`
- Test: `./gradlew testDebugUnitTest`

## Modules
### game_state
Represent board cells, Player enum, Position index, and a pure immutable Board with validation; GameState.makeMove(position: Position): GameState? tracks player turns and applies moves (returns null on invalid moves); exposes terminal WIN/DRAW/NONE and detects draws. Covers F2, AC2, and F4.
- Files: `app/src/main/java/com/example/tictactoe/Position.kt`, `app/src/main/java/com/example/tictactoe/Board.kt`, `app/src/main/java/com/example/tictactoe/GameState.kt`, `app/src/test/java/com/example/tictactoe/GameTest.kt`
- Depends on: (nothing)
- Covers: F2, AC2, F4

### minimax_ai
Implement the unbeatable Minimax AI for O. bestMove(state: GameState): Position selects the optimal move; scoreTerminal uses -1/0/1; scenario harness plays all 9 opening moves against random humans and asserts the AI never loses. Covers F1, AC1, and F4.
- Files: `app/src/main/java/com/example/tictactoe/MinimaxAI.kt`, `app/src/test/java/com/example/tictactoe/MinimaxTest.kt`, `app/src/test/java/com/example/tictactoe/AIUnbeatabilityTest.kt`
- Depends on: game_state
- Covers: F1, AC1, F4

### ui
Jetpack Compose UI with @Composable MainScreen(game, onRestart) and GameUI(game, onClickCell); renders 3x3 LazyGrid board cells, derives win/draw message, and restart resets state; board cells, message, and button carry Modifier.testTag for on-node lookup. Covers F3, AC4, AC3, and F4.
- Files: `app/src/main/java/com/example/tictactoe/MainActivity.kt`, `app/src/main/java/com/example/tictactoe/MainScreen.kt`, `app/src/main/java/com/example/tictactoe/GameUI.kt`, `app/src/androidTest/java/com/example/tictactoe/RestartUiTest.kt`
- Depends on: game_state, minimax_ai
- Covers: F3, AC4, AC3, F4

## Data flow
- MainActivity initializes GameState and renders MainScreen
- Player taps a cell, calling GameState.makeMove(position); returns null on invalid move
- After a human move, MainActivity calls MinimaxAI.bestMove(state) to compute O's optimal Position
- MainActivity applies the AI's Position via GameState.makeMove(aiMove); UI recomposes with updated board, win/draw message, and restart button
- Restart button resets GameState to a fresh empty board

## Test strategy
JVM JUnit 4 unit tests (run by ./gradlew testDebugUnitTest) cover Board/GameState validation via makeMove(position), win conditions, draws, and Minimax scoring; the AIUnbeatabilityTest harness plays all nine opening moves against random human moves and asserts the O AI never loses. AC3 is verified with a Compose test (androidTest) using createComposeRule and onNodeWithText to assert the board cells, win/draw message, and restart button are rendered, with Modifier.testTag on those elements. RestartUiTest verifies the restart button resets game state. All game/AI tests run on the JVM; Compose rendering tests run via connectedDebugAndroidTest after installDebug.

## Risks
- Compose on API 29 needs a Compose BOM and compatible compiler plugin (already provided by the template build files)
- Minimax correctness must be proven by the scenario harness asserting the AI never loses in every terminal line
- Invalid-move validation must return null so UI/tests can detect it
- Compose rendering must be asserted with Compose testing (createComposeRule/onNodeWithText) rather than a raw window dump
- Instrumentation tests (androidTest) run on device via connectedDebugAndroidTest, not via testDebugUnitTest
- All files must stay under app/src/main or app/src/test or app/src/androidTest
