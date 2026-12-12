import androidx.appcompat.app.AppCompatActivity;
import androidx.compose.material3.MaterialTheme;
import androidx.compose.runtime.Composable;
import androidx.compose.runtime.collectAsState;
import androidx.compose.runtime.getValue;
import androidx.compose.runtime.mutableStateOf;
import androidx.compose.ui.Modifier;
import androidx.compose.ui.platform.TestTag;
import androidx.compose.ui.unit.dp;

@Composable fun TicTacToeScreen(state: GameState) {
    // Implement the full Composable using the GameState contract
    // ... (cell grid, status text, restart button, etc.) ...
}

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                TicTacToeScreen(GameState.initial())
            }
        }
    }
}
}
