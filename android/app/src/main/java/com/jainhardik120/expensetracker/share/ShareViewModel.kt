package com.jainhardik120.expensetracker.share

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.jainhardik120.expensetracker.auth.AuthRepository
import com.jainhardik120.expensetracker.auth.AuthState
import com.jainhardik120.expensetracker.data.entity.AttachmentMatchBody
import com.jainhardik120.expensetracker.data.entity.AttachmentMatchResponse
import com.jainhardik120.expensetracker.data.entity.AttachmentReading
import com.jainhardik120.expensetracker.data.entity.CreateAttachmentBody
import com.jainhardik120.expensetracker.data.entity.OcrLine
import com.jainhardik120.expensetracker.data.entity.Result
import com.jainhardik120.expensetracker.data.entity.SmsCandidate
import com.jainhardik120.expensetracker.data.entity.StatementCandidate
import com.jainhardik120.expensetracker.data.remote.ExpenseTrackerAPI
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.ZoneId
import javax.inject.Inject

enum class SharePhase { Reading, Ready, Saving, Done, SignedOut, Failed }

enum class ShareTab { Transactions, Sms }

data class Selection(val kind: ShareTab, val id: String)

data class ShareUiState(
    val phase: SharePhase = SharePhase.Reading,
    val preview: Bitmap? = null,
    val fileName: String = "",
    val reading: AttachmentReading? = null,
    val statements: List<StatementCandidate> = emptyList(),
    val sms: List<SmsCandidate> = emptyList(),
    val suggested: Selection? = null,
    val selected: Selection? = null,
    val tab: ShareTab = ShareTab.Transactions,
    val query: String = "",
    val searching: Boolean = false,
    val message: String? = null
)

@HiltViewModel
class ShareViewModel @Inject constructor(
    private val api: ExpenseTrackerAPI,
    private val auth: AuthRepository,
    @param:ApplicationContext private val context: Context
) : ViewModel() {
    private val _state = MutableStateFlow(ShareUiState())
    val state: StateFlow<ShareUiState> = _state

    private var bytes: ByteArray? = null
    private var mimeType = ""
    private var lines: List<OcrLine> = emptyList()
    private var started = false
    private var searchJob: Job? = null

    fun start(uri: Uri, type: String?) {
        if (started) return
        started = true
        viewModelScope.launch {
            if (auth.state.first { it !is AuthState.Loading } !is AuthState.SignedIn) {
                _state.update { it.copy(phase = SharePhase.SignedOut) }
                return@launch
            }
            mimeType = resolveType(uri, type)
            if (mimeType !in SUPPORTED) {
                fail("Only images and PDFs can be attached")
                return@launch
            }
            val name = displayName(uri)
            val data = withContext(Dispatchers.IO) {
                context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            }
            if (data == null || data.size > MAX_BYTES) {
                fail(if (data == null) "Could not open the file" else "The file is larger than 15 MB")
                return@launch
            }
            bytes = data
            val read = runCatching { TextReader.read(context, uri, mimeType) }.getOrNull()
            lines = read?.lines.orEmpty()
            _state.update { it.copy(fileName = name, preview = read?.preview) }
            val pdf = if (mimeType == PDF) {
                withContext(Dispatchers.Default) { Base64.encodeToString(data, Base64.NO_WRAP) }
            } else {
                null
            }
            match(
                AttachmentMatchBody(lines = lines, pdf = pdf, fileName = name, timeZone = zone()),
                initial = true
            )
        }
    }

    fun onQuery(query: String) {
        _state.update { it.copy(query = query) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(SEARCH_DELAY_MS)
            val current = _state.value
            match(
                AttachmentMatchBody(
                    reading = current.reading,
                    query = query.takeIf { it.isNotBlank() },
                    timeZone = zone()
                ),
                initial = false
            )
        }
    }

    fun onTab(tab: ShareTab) = _state.update { it.copy(tab = tab) }

    fun onSelect(selection: Selection) = _state.update { it.copy(selected = selection) }

    fun attach() {
        val data = bytes ?: return
        val selected = _state.value.selected ?: return
        _state.update { it.copy(phase = SharePhase.Saving, message = null) }
        viewModelScope.launch {
            val encoded = withContext(Dispatchers.Default) { Base64.encodeToString(data, Base64.NO_WRAP) }
            val body = CreateAttachmentBody(
                statementId = selected.id.takeIf { selected.kind == ShareTab.Transactions },
                smsNotificationId = selected.id.takeIf { selected.kind == ShareTab.Sms },
                fileName = _state.value.fileName,
                mimeType = mimeType,
                data = encoded,
                reading = _state.value.reading,
                text = lines.joinToString("\n") { it.text }.take(MAX_TEXT)
            )
            when (val result = api.createAttachment(body)) {
                is Result.Success -> _state.update {
                    it.copy(
                        phase = SharePhase.Done,
                        message = if (result.data?.duplicate == true) "Already attached" else "Attached"
                    )
                }
                else -> _state.update {
                    it.copy(phase = SharePhase.Ready, message = errorText(result))
                }
            }
        }
    }

    private suspend fun match(body: AttachmentMatchBody, initial: Boolean) {
        _state.update { it.copy(searching = true) }
        when (val result = api.matchAttachment(body)) {
            is Result.Success -> result.data?.let { apply(it, initial) }
            else -> if (initial) fail(errorText(result)) else _state.update {
                it.copy(searching = false, message = errorText(result))
            }
        }
    }

    private fun apply(response: AttachmentMatchResponse, initial: Boolean) {
        val suggested = response.suggestion?.let {
            Selection(if (it.kind == "sms") ShareTab.Sms else ShareTab.Transactions, it.id)
        }
        _state.update { current ->
            current.copy(
                phase = SharePhase.Ready,
                reading = if (initial) response.reading else current.reading,
                statements = response.statements,
                sms = response.sms,
                suggested = if (initial) suggested else current.suggested,
                selected = if (initial) suggested else current.selected,
                tab = when {
                    !initial -> current.tab
                    suggested != null -> suggested.kind
                    response.statements.isEmpty() && response.sms.isNotEmpty() -> ShareTab.Sms
                    else -> ShareTab.Transactions
                },
                searching = false,
                message = null
            )
        }
    }

    private fun fail(message: String) =
        _state.update { it.copy(phase = SharePhase.Failed, searching = false, message = message) }

    private fun errorText(result: Result<*, *>): String =
        (result.errorBody as? com.jainhardik120.expensetracker.data.entity.MessageError)?.message
            ?: result.errorMessage
            ?: "Something went wrong"

    private fun resolveType(uri: Uri, type: String?): String =
        (context.contentResolver.getType(uri) ?: type ?: "").lowercase().let {
            if (it == "image/jpg") "image/jpeg" else it
        }

    private fun displayName(uri: Uri): String =
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }
            ?: uri.lastPathSegment
            ?: "attachment"

    private fun zone() = ZoneId.systemDefault().id

    private companion object {
        const val MAX_BYTES = 15 * 1024 * 1024
        const val MAX_TEXT = 20_000
        const val SEARCH_DELAY_MS = 350L
        const val PDF = "application/pdf"
        val SUPPORTED = setOf("image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf")
    }
}
