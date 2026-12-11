package com.example.tictactoe

class Board(
    val cells: List<Player?> = List(9) { null }
) {
    init {
        require(cells.size == 9) {
            "Board must have exactly 9 cells but had ${cells.size}"
        }
    }

    operator fun get(position: Position): Player? = cells[position.index]

    fun place(position: Position, player: Player): Board {
        if (cells[position.index] != null) {
            throw IllegalStateException("Cell ${position.index} is already occupied")
        }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> =
        (0 until 9).map { Position(it) }.filter { cells[it.index] == null }

    fun isFull(): Boolean = cells.none { it == null }

    override fun equals(other: Any?): Boolean = this === other || (other is Board && cells == other.cells)

    override fun hashCode(): Int = cells.hashCode()

    fun winner(): Player? {
        val lines = listOf(
            listOf(0, 1, 2), listOf(3, 4, 5), listOf(6, 7, 8),
            listOf(0, 3, 6), listOf(1, 4, 7), listOf(2, 5, 8),
            listOf(0, 4, 8), listOf(2, 4, 6),
        )
        for (line in lines) {
            val a = cells[line[0]]
            if (a != null && a == cells[line[1]] && a == cells[line[2]]) {
                return a
            }
        }
        return null
    }
}
