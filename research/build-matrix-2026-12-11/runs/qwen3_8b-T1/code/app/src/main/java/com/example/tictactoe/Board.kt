package com.example.tictactoe

class Board(val cells: List<Player?> = List(9) { null }) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Board) return false
        return cells == other.cells
    }

    override fun hashCode(): Int {
        return cells.hashCode()
    }

    init {
        if (cells.size != 9) {
            throw IllegalArgumentException("Board must have exactly 9 cells: ${cells.size}")
        }
    }

    operator fun get(position: Position): Player? {
        return cells[position.index]
    }

    fun place(position: Position, player: Player): Board {
        if (cells[position.index] != null) {
            throw IllegalStateException("Cell at position $position is already occupied")
        }
        return Board(cells.mapIndexed { index, cell ->
            if (index == position.index) player else cell
        })
    }

    fun emptyPositions(): List<Position> {
        return cells.withIndex().filter { it.value == null }.
            map { Position(it.index) }.
            sortedBy { it.index }
    }

    fun isFull(): Boolean {
        return cells.all { it != null }
    }

    fun winner(): Player? {
        val lines = listOf(
            listOf(0, 1, 2),
            listOf(3, 4, 5),
            listOf(6, 7, 8),
            listOf(0, 3, 6),
            listOf(1, 4, 7),
            listOf(2, 5, 8),
            listOf(0, 4, 8),
            listOf(2, 4, 6)
        )
        for (line in lines) {
            val player = cells[line[0]]
            if (player != null && line.all { cells[it] == player }) {
                return player
            }
        }
        return null
    }
}