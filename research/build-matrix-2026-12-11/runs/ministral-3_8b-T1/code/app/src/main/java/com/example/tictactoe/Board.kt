package com.example.tictactoe

class Board(val cells: List<Player?> = List(9) { null }) {
    init {
        if (cells.size != 9) {
            throw IllegalArgumentException("Board must have exactly 9 cells")
        }
    }

    operator fun get(position: Position): Player? {
        return cells[position.index]
    }

    fun place(position: Position, player: Player): Board {
        if (this[position] != null) {
            throw IllegalStateException("Cell at position ${position.index} is already occupied")
        }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> {
        return cells.mapIndexedNotNull { index, player -> 
            if (player == null) Position(index) else null
        }
    }

    fun isFull(): Boolean {
        return cells.all { it != null }
    }

    fun winner(): Player? {
        // Check rows
        for (i in 0..2) {
            if (cells[i * 3] != null && cells[i * 3] == cells[i * 3 + 1] && cells[i * 3] == cells[i * 3 + 2]) {
                return cells[i * 3]
            }
        }
        // Check columns
        for (i in 0..2) {
            if (cells[i] != null && cells[i] == cells[i + 3] && cells[i] == cells[i + 6]) {
                return cells[i]
            }
        }
        // Check diagonals
        if (cells[0] != null && cells[0] == cells[4] && cells[0] == cells[8]) {
            return cells[0]
        }
        if (cells[2] != null && cells[2] == cells[4] && cells[2] == cells[6]) {
            return cells[2]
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