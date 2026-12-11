package com.example.tictactoe

import java.util.Objects

class Board(val cells: List<Player?> = List(9) { null }) {
    init {
        require(cells.size == 9) { "Board must contain exactly 9 cells." }
    }

    operator fun get(position: Position): Player? {
        return cells[position.index]
    }

    fun place(position: Position, player: Player): Board {
        if (cells[position.index] != null) {
            throw IllegalStateException("Cell at position ${position.index} is already occupied.")
        }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> {
        val positions = mutableListOf<Position>()
        for (i in 0 until 9) {
            if (cells[i] == null) {
                positions.add(Position(i))
            }
        }
        return positions
    }

    fun isFull(): Boolean {
        return !emptyPositions().any()
    }

    fun winner(): Player? {
        val winningLines = listOf(
            // Rows
            listOf(0, 1, 2),
            listOf(3, 4, 5),
            listOf(6, 7, 8),
            // Columns
            listOf(0, 3, 6),
            listOf(1, 4, 7),
            listOf(2, 5, 8),
            // Diagonals
            listOf(0, 4, 8),
            listOf(2, 4, 6)
        )

        for (line in winningLines) {
            val indices = line.toIntArray()
            val player = cells[indices[0]]
            if (player != null) {
                var complete = true
                for (i in 1..2) {
                    if (cells[indices[i]] != player) {
                        complete = false
                        break
                    }
                }
                if (complete) {
                    return player
                }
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
        return Objects.hash(cells)
    }
}