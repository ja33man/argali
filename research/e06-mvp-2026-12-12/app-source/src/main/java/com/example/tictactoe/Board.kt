package com.example.tictactoe

class Board(val cells: List<Player?>) {
    init {
        require(cells.size == 9) { "Board must have exactly 9 cells" }
    }

    operator fun get(position: Position): Player? {
        return cells[position.index]
    }

    fun place(position: Position, player: Player): Board {
        val current = cells[position.index]
        if (current != null) {
            throw IllegalStateException("Cell already occupied")
        }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> {
        return cells.indices.filter { cells[it] == null }.map { Position(it) }
    }

    fun isFull(): Boolean {
        return cells.none { it == null }
    }

    fun winner(): Player? {
        val winLines = listOf(
            listOf(0, 1, 2), listOf(3, 4, 5), listOf(6, 7, 8), // Rows
            listOf(0, 3, 6), listOf(1, 4, 7), listOf(2, 5, 8), // Cols
            listOf(0, 4, 8), listOf(2, 4, 6)                      // Diagonals
        )

        for (line in winLines) {
            val p1 = cells[line[0]]
            val p2 = cells[line[1]]
            val p3 = cells[line[2]]

            if (p1 != null && p1 == p2 && p1 == p3) {
                return p1
            }
        }
        return null
    }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Board) return false
        return cells == other.cells
    }

    override fun hashCode(): Int {
        return cells.hashCode()
    }
}

// Default constructor for empty board
fun Board() = Board(List(9) { null })
