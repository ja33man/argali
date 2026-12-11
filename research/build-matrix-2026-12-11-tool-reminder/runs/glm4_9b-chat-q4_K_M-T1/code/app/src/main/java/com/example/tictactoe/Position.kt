@JvmInline
data class Position(val index: Int) {
    init {
        require(index in 0..8) { "Index must be in 0..8" }
    }
}