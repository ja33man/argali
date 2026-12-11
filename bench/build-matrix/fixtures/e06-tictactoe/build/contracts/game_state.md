# Contract: game_state

Pure tic-tac-toe rules with no Android imports: players, cell positions, an immutable board and an immutable game state that alternates turns and reports win/draw.

## Interface
### `enum class Player { X, O; val opponent: Player }` (type)
The two players. X always moves first. opponent returns the other player (X.opponent == O, O.opponent == X).

### `@JvmInline value class Position(val index: Int)` (type)
One board cell, index 0..8 in row-major order (0 1 2 / 3 4 5 / 6 7 8). The init block validates the range.
- Errors: IllegalArgumentException when index is not in 0..8

### `class Board(val cells: List<Player?> = List(9) { null })` (class)
Immutable 3x3 board; null means empty. Requires exactly 9 cells. Has equals/hashCode based on cells.
- Errors: IllegalArgumentException when cells.size != 9

### `operator fun Board.get(position: Position): Player?` (method)
The player in that cell, or null when empty.

### `fun Board.place(position: Position, player: Player): Board` (method)
A new Board with the cell set to player; the receiver is unchanged.
- Errors: IllegalStateException when the cell is already occupied

### `fun Board.emptyPositions(): List<Position>` (method)
Empty cells in ascending index order.

### `fun Board.isFull(): Boolean` (method)
True when no cell is empty.

### `fun Board.winner(): Player?` (method)
The player owning a full line, or null. Lines: rows 0-1-2, 3-4-5, 6-7-8; columns 0-3-6, 1-4-7, 2-5-8; diagonals 0-4-8, 2-4-6.

### `data class GameState(val board: Board, val currentPlayer: Player)` (class)
Immutable game: the board and whose turn it is. companion object { fun initial(): GameState } returns an empty board with currentPlayer == Player.X.

### `fun GameState.makeMove(position: Position): GameState?` (method)
Places currentPlayer at position and returns a new GameState whose currentPlayer is the opponent. Returns null (and changes nothing) when the cell is occupied or the game is already over. Turns always alternate: X, O, X, O ...

### `val GameState.winner: Player?` (method)
board.winner().

### `val GameState.isDraw: Boolean` (method)
True when the board is full and winner == null.

### `val GameState.isOver: Boolean` (method)
True when winner != null or the board is full.

## Examples
```
val s = GameState.initial(); s.currentPlayer == Player.X; s.board.emptyPositions().size == 9; s.winner == null; !s.isOver
```
```
GameState.initial().makeMove(Position(4))!!: board[Position(4)] == Player.X, currentPlayer == Player.O
```
```
Moves 0,3,1,4,2 (X at 0,1,2; O at 3,4): winner == Player.X, isOver == true, and any further makeMove returns null
```
```
Moves 0,1,2,4,3,5,7,6,8 (X at 0,2,3,7,8; O at 1,4,5,6): board full, winner == null, isDraw == true
```
```
After makeMove(Position(0)), makeMove(Position(0)) again returns null
```
```
Position(9) and Position(-1) throw IllegalArgumentException
```

## Notes
Put each type in its own file: Player.kt, Position.kt, Board.kt, GameState.kt. Member functions or extension functions are both fine as long as call sites look like the signatures. No Android imports.
