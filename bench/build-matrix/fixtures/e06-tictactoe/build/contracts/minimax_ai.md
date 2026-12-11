# Contract: minimax_ai

Unbeatable computer player: full minimax over the game tree for whoever is currentPlayer.

## Interface
### `class MinimaxAI` (class)
Stateless; safe to reuse.

### `fun MinimaxAI.bestMove(state: GameState): Position?` (method)
The best move for state.currentPlayer, or null when state.isOver. Score: win = 10 - depth, loss = depth - 10, draw = 0 (prefer faster wins and slower losses). Among equal scores prefer the center 4, then corners 0, 2, 6, 8, then edges 1, 3, 5, 7.

## Examples
```
X played 0 (O to move): bestMove == Position(4) (any other reply loses)
```
```
X played 4 (O to move): bestMove == Position(0) (corners are best, 0 comes first)
```
```
Moves 0,4,1 (X at 0,1; O at 4; O to move): bestMove == Position(2) (block)
```
```
Moves 0,4,1,2,8 (X at 0,1,8; O at 2,4; O to move): bestMove == Position(6) (win on 2-4-6)
```
```
Exhaustive check: X tries every possible move sequence while O always plays bestMove; X never wins
```
```
A finished game: bestMove returns null
```

## Notes
Pure Kotlin, no Android imports. The tree is small (at most 9! leaves) so no depth limit or caching is needed, though alpha-beta pruning is welcome.
