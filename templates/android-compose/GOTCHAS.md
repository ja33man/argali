# Pitfalls of this template

Shown to the coder or the test author only when a task touches matching files.
Each line is general Kotlin, Compose or JUnit knowledge; models got these
wrong in earlier builds.

## *.kt
- A `@JvmInline` class must be declared `value class`; `@JvmInline class` does not compile.
- `List` has no `contentEquals`; compare lists with `==`.
- `equals` and `hashCode` of a `data class` or `value class` are generated; do not declare them yourself.
- A `value class` or `data class` compares by value; to order it, compare a property (`a.index < b.index`), not the class itself.
- Read a nullable value once into a local `val` before using it, so smart casts work.

## *Screen.kt, *Activity.kt, *View.kt (code)
- `Modifier.testTag(...)` needs `import androidx.compose.ui.platform.testTag`.
- `var x by remember { mutableStateOf(v) }` needs `import androidx.compose.runtime.getValue` and `import androidx.compose.runtime.setValue`.
- Keep the screen's state inside the screen: `remember { mutableStateOf(...) }` of a parameter keeps the first value forever and ignores later changes.
- Make a tappable cell with `Modifier.clickable { ... }` on a `Box` that contains its `Text`; put `testTag` on that `Box`.
- Material 3 components come from `androidx.compose.material3`; there is no `androidx.compose.material3.TextTag`.
- An Activity calls `setContent { MaterialTheme { Screen() } }` inside `onCreate` after `super.onCreate(savedInstanceState)`.

## *Test.kt (tests)
- JUnit 4: `@Test` goes only on public functions without parameters. Helper functions get no annotation.
- For an expected exception use `assertThrows(IllegalArgumentException::class.java) { ... }` (org.junit.Assert) or `assertFailsWith<IllegalArgumentException> { ... }` (kotlin.test): the code under test goes inside the braces.
- Test only through the contract's public API: if the contract describes an immutable class, do not assign to it (`board[i] = x` does not compile).
- Import every assertion you use (`import org.junit.Assert.assertEquals`, ...).
