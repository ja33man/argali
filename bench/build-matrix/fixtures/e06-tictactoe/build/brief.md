# Tic-Tac-Toe Game with Minimax AI

A tic-tac-toe game for Android using Jetpack Compose where the human plays X against an unbeatable minimax AI for O. The app displays the winner or a draw and includes a restart button. The game logic and AI are implemented in plain Kotlin classes with JUnit unit tests, and the app runs on Android 10 (API 29).

## Features
- **F1 Minimax AI**: An unbeatable AI for the O player using the minimax algorithm to determine the best move.
- **F2 Game State Management**: A class to manage the game board, player turns, and win conditions.
- **F3 Jetpack Compose UI**: A responsive UI for the 3x3 board, win message, and restart button using Jetpack Compose.
- **F4 JUnit Unit Tests**: Unit tests for the game logic and AI to ensure correctness.

## Acceptance criteria
- [ ] **AC1** The minimax AI must select the optimal move for the O player in all scenarios.  
  _Verify:_ Run the AI against a human player in multiple scenarios and verify it never loses.
- [ ] **AC2** The game state must correctly track the board, player turns, and win conditions.  
  _Verify:_ Run the game logic tests using JUnit and verify all win conditions and draws are handled correctly.
- [ ] **AC3** The UI must display the game board, win message, and restart button.  
  _Verify:_ Run the app and verify the UI renders the board, win message, and restart button.
- [ ] **AC4** The game must restart when the restart button is clicked.  
  _Verify:_ Click the restart button and verify the board resets and the game state is reset.

## Constraints
- The app must run on Android 10 (API 29) and use only libraries and features compatible with that version.
- Jetpack Compose must be used for the UI.
- All game logic and AI must be implemented in plain Kotlin classes.
- The app must not use any persistent storage for the game state.

## Out of scope
- Dark mode support
