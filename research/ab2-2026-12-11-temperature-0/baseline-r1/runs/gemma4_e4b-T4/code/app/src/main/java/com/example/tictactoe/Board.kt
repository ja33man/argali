package com.example.tictactoe

data class Board(val cells: List<Player?> = List(9) { null }) {
    init {
        require(cells.size == 9) { "Board requires exactly 9 cells, was ${cells.size}" }
    }

    operator fun get(position: Position): Player? = cells[position.index]

    fun place(position: Position, player: Player): Board {
        val index = position.index
        if (cells[index] != null) {
            throw IllegalStateException("Cell $index is already occupied")
        }
        val newCells = cells.toMutableList()
        newCells[index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> =
        (0..8).map { Position(it) }.filter { cells[it.index] == null }

    fun isFull(): Boolean = cells.none { it == null }

    fun winner(): Player? {
        val lines = listOf(
            listOf(0, 1, 2),
            listOf(3, 4, 5),
            listOf(6, 7, 8),
            listOf(0, 3, 6),
            listOf(1, 4, 7),
            listOf(2, 5, 8),
            listOf(0, 4, 8),
            listOf(2, 4, 6),
        )
        for (line in lines) {
            val c0 = cells[line[0]]
            val c1 = cells[line[1]]
            val c2 = cells[line[2]]
            if (c0 == c1 && c1 == c2 && c0 != null) {
                return c0
            }
        }
        return null
    }
}