package com.example.tictactoe

import java.util.Collections


class Board(val cells: List<Player?> = List(9) { null }) {
    init {
        require(cells.size == 9) { "Board must have exactly 9 cells" }
    }

    operator fun get(position: Position): Player? {
        return cells[position.index]
    }

    fun place(position: Position, player: Player): Board {
        require(cells[position.index] == null) { throw IllegalStateException("Cell is already occupied") }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> {
        return cells.mapIndexedNotNull { index, cell -> if (cell == null) Position(index) else null }
    }

    fun isFull(): Boolean {
        return cells.all { it != null }
    }

    fun winner(): Player? {
        val winningLines = listOf(
            listOf(0, 1, 2),
            listOf(3, 4, 5),
            listOf(6, 7, 8),
            listOf(0, 3, 6),
            listOf(1, 4, 7),
            listOf(2, 5, 8),
            listOf(0, 4, 8),
            listOf(2, 4, 6)
        )
        for (line in winningLines) {
            val firstPlayer = cells[line[0]]
            if (firstPlayer != null && line.all { cells[it] == firstPlayer }) {
                return firstPlayer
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