package com.example.tictactoe

import java.util.Objects

class Board(val cells: List<Player?> = List(9) { null }) {
    init {
        require(cells.size == 9) { "Board must contain exactly 9 cells, but had ${cells.size}" }
    }

    operator fun get(position: Position): Player? = cells[position.index]

    fun place(position: Position, player: Player): Board {
        if (cells[position.index] != null) {
            throw IllegalStateException("Cell at index ${position.index} is already occupied.")
        }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> {
        return cells.indices.filter { cells[it] == null }.map { Position(it) }.sortedBy { it.index }
    }

    fun isFull(): Boolean = cells.all { it != null }

    fun winner(): Player? {
        // Winning lines: rows (0-1-2, 3-4-5, 6-7-8), columns (0-3-6, 1-4-7, 2-5-8), diagonals (0-4-8, 2-4-6)
        val lines = listOf(
            listOf(0, 1, 2), listOf(3, 4, 5), listOf(6, 7, 8), // Rows
            listOf(0, 3, 6), listOf(1, 4, 7), listOf(2, 5, 8), // Columns
            listOf(0, 4, 8), listOf(2, 4, 6) // Diagonals
        )

        for (line in lines) {
            val cellIndices = line.map { it }
            val cellValues = cellIndices.map { cells[it] }

            if (cellValues.all { it != null } && cellValues.all { it == cellValues[0] }) {
                return cellValues[0]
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