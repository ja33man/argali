package com.example.tictactoe

/**
 * Immutable 3x3 tic-tac-toe board.
 *
 * A cell holds a [Player] or null when it is empty.
 *
 * @param cells the nine board cells in row-major order; must be exactly 9.
 */
class Board(val cells: List<Player?> = List(9) { null }) {

    init {
        require(cells.size == 9) { "Board must have exactly 9 cells, got ${cells.size}" }
    }

    operator fun get(position: Position): Player? = cells[position.index]

    /** Returns a new board with [position] set to [player]; the receiver is unchanged. */
    fun place(position: Position, player: Player): Board {
        if (cells[position.index] != null) {
            throw IllegalStateException("Cell ${position.index} is already occupied by ${cells[position.index]}")
        }
        return Board(cells.mapIndexed { i, cell ->
            if (i == position.index) player else cell
        })
    }

    fun emptyPositions(): List<Position> =
        cells.mapIndexedNotNull { index, cell ->
            if (cell == null) Position(index) else null
        }

    fun isFull(): Boolean = emptyPositions().isEmpty()

    fun winner(): Player? {
        val lines = listOf(
            // rows
            listOf(0, 1, 2), listOf(3, 4, 5), listOf(6, 7, 8),
            // columns
            listOf(0, 3, 6), listOf(1, 4, 7), listOf(2, 5, 8),
            // diagonals
            listOf(0, 4, 8), listOf(2, 4, 6)
        )
        for (line in lines) {
            val a = cells[line[0]]
            val b = cells[line[1]]
            val c = cells[line[2]]
            if (a != null && b == a && c == a) return a
        }
        return null
    }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Board) return false
        return cells == other.cells
    }

    override fun hashCode(): Int = cells.hashCode()

    override fun toString(): String =
        cells.joinToString("\n", "[ ", " ]\n") { it?.toString().orEmpty() }
}