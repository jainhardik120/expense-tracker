package com.jainhardik120.expensetracker.share

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import com.jainhardik120.expensetracker.MainActivity
import com.jainhardik120.expensetracker.ui.theme.ExpenseTrackerTheme
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class ShareActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val uri = intent.sharedUri()
        if (uri == null) {
            finish()
            return
        }
        enableEdgeToEdge()
        setContent {
            ExpenseTrackerTheme {
                val viewModel: ShareViewModel = hiltViewModel()
                val state by viewModel.state.collectAsState()
                LaunchedEffect(uri) { viewModel.start(uri, intent.type) }
                LaunchedEffect(state.phase) {
                    if (state.phase == SharePhase.Done) {
                        Toast.makeText(this@ShareActivity, state.message ?: "Attached", Toast.LENGTH_SHORT).show()
                        finish()
                    }
                }
                ShareSheet(
                    state = state,
                    onQuery = viewModel::onQuery,
                    onTab = viewModel::onTab,
                    onSelect = viewModel::onSelect,
                    onAttach = viewModel::attach,
                    onOpenApp = {
                        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        finish()
                    },
                    onClose = ::finish
                )
            }
        }
    }

    override fun finish() {
        super.finish()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        } else {
            @Suppress("DEPRECATION")
            overridePendingTransition(0, 0)
        }
    }

    private fun Intent.sharedUri(): Uri? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            getParcelableExtra(Intent.EXTRA_STREAM)
        }
}
