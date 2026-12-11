package com.example.tictactoe

class Board(val cells: List<Player?> = List(9) { null }) {
    init {
        require(cells.size == 9) { "Board must have exactly 9 cells" }
    }

    operator fun get(position: Position): Player? = cells[position.index]

    fun place(position: Position, player: Player): Board {
        require(cells[position.index] == null) { "Cell is already occupied" }
        val newCells = cells.toMutableList()
        newCells[position.index] = player
        return Board(newCells)
    }

    fun emptyPositions(): List<Position> {
        val emptyIndices = cells.withIndex().filter { it.value == null }.map { it.index }
        return emptyIndices.map { Position(it) }
    }

    fun isFull(): Boolean = emptyPositions().isEmpty()

    fun winner(): Player? {
        val lines = listOf(
            listOf(0, 1, 2), listOf(3, 4, 5), listOf(6, 7, 8),
            listOf(0, 3, 6), listOf(1, 4, 7), listOf(2, 5, 8),
            listOf(0, 4, 8), listOf(2, 4, 6)
        )

        for (line in lines) {
            val (a, b, c) = cells[line[0]]!! to cells[line[1]]!! to cells[line[2]]!!
operator fun Pair<Player, Player>.component3(): Player = third
operator fun Pair<Player, Player>.component2(): Player = second
operator fun Pair<Player, Player>.component3(): Player = third
            println("a: $a, b: $b, c: $c")
println("a: $a, b: $b, c: $c")
if (a == b && b == c && a != null) return a
        }

        return null
    }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Board) return false

        if (cells != other.cells) return false

        return true
    }

    override fun hashCode(): Int = cells.hashCode()
}
