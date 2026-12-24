package com.jainhardik120.expensetracker.share

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jainhardik120.expensetracker.data.entity.AttachmentReading
import com.jainhardik120.expensetracker.ui.screens.formatAmount
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val rowDate = DateTimeFormatter.ofPattern("d MMM yyyy, h:mm a")
private val readDate = DateTimeFormatter.ofPattern("d MMM yyyy")

private data class CandidateRowData(
    val selection: Selection,
    val amount: Double,
    val title: String,
    val subtitle: String,
    val reasons: List<String>,
    val attachments: Int
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShareSheet(
    state: ShareUiState,
    onQuery: (String) -> Unit,
    onTab: (ShareTab) -> Unit,
    onSelect: (Selection) -> Unit,
    onAttach: () -> Unit,
    onOpenApp: () -> Unit,
    onClose: () -> Unit
) {
    ModalBottomSheet(
        onDismissRequest = onClose,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Header(state)
            when (state.phase) {
                SharePhase.Reading -> {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Text("Reading the file…", style = MaterialTheme.typography.bodyMedium)
                }
                SharePhase.SignedOut -> {
                    Text("Sign in to Expense Tracker first, then share the file again.")
                    Button(onClick = onOpenApp, modifier = Modifier.fillMaxWidth()) { Text("Open Expense Tracker") }
                }
                SharePhase.Failed -> {
                    Text(state.message ?: "Something went wrong", color = MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick = onClose, modifier = Modifier.fillMaxWidth()) { Text("Close") }
                }
                SharePhase.Ready, SharePhase.Saving, SharePhase.Done -> Picker(
                    state = state,
                    onQuery = onQuery,
                    onTab = onTab,
                    onSelect = onSelect,
                    onAttach = onAttach
                )
            }
        }
    }
}

@Composable
private fun Header(state: ShareUiState) {
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        state.preview?.let {
            Image(
                bitmap = it.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                alignment = Alignment.TopCenter,
                modifier = Modifier
                    .size(width = 56.dp, height = 84.dp)
                    .clip(RoundedCornerShape(8.dp))
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "Attach to a transaction",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold
            )
            state.reading?.let { reading ->
                reading.amount?.let {
                    Text(formatAmount(it), style = MaterialTheme.typography.titleMedium)
                }
                readingDetails(reading)?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

private fun readingDetails(reading: AttachmentReading): String? = listOfNotNull(
    reading.date?.let { runCatching { LocalDate.parse(it).format(readDate) }.getOrNull() },
    reading.time,
    reading.merchant,
    reading.cardLast4?.let { "Card ••$it" },
    reading.reference?.let { "Ref $it" }
).joinToString(" · ").ifBlank { null }

@Composable
private fun Picker(
    state: ShareUiState,
    onQuery: (String) -> Unit,
    onTab: (ShareTab) -> Unit,
    onSelect: (Selection) -> Unit,
    onAttach: () -> Unit
) {
    OutlinedTextField(
        value = state.query,
        onValueChange = onQuery,
        singleLine = true,
        leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
        placeholder = { Text("Search an amount or a name") },
        modifier = Modifier.fillMaxWidth()
    )
    PrimaryTabRow(selectedTabIndex = state.tab.ordinal) {
        Tab(
            selected = state.tab == ShareTab.Transactions,
            onClick = { onTab(ShareTab.Transactions) },
            text = { Text("Transactions (${state.statements.size})") }
        )
        Tab(
            selected = state.tab == ShareTab.Sms,
            onClick = { onTab(ShareTab.Sms) },
            text = { Text("SMS (${state.sms.size})") }
        )
    }
    if (state.searching) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
    val rows = if (state.tab == ShareTab.Transactions) statementRows(state) else smsRows(state)
    if (rows.isEmpty()) {
        Text(
            text = if (state.query.isBlank()) "Nothing matches the amount on the file. Search to find it."
            else "Nothing found for “${state.query}”.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(vertical = 16.dp)
        )
    } else {
        LazyColumn(modifier = Modifier.heightIn(max = 360.dp)) {
            items(rows, key = { "${it.selection.kind}-${it.selection.id}" }) { row ->
                CandidateRow(
                    row = row,
                    selected = state.selected == row.selection,
                    suggested = state.suggested == row.selection,
                    onClick = { onSelect(row.selection) }
                )
                HorizontalDivider()
            }
        }
    }
    state.message?.takeIf { state.phase == SharePhase.Ready }?.let {
        Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
    }
    Button(
        onClick = onAttach,
        enabled = state.selected != null && state.phase == SharePhase.Ready,
        modifier = Modifier.fillMaxWidth()
    ) {
        Icon(Icons.Filled.AttachFile, contentDescription = null)
        Spacer(modifier = Modifier.width(8.dp))
        Text(if (state.phase == SharePhase.Saving) "Attaching…" else "Attach")
    }
}

@Composable
private fun CandidateRow(row: CandidateRowData, selected: Boolean, suggested: Boolean, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        RadioButton(selected = selected, onClick = onClick)
        Column(modifier = Modifier.weight(1f)) {
            Text(row.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Medium)
            Text(
                row.subtitle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            val notes = listOfNotNull(
                "Suggested".takeIf { suggested },
                row.reasons.joinToString(" · ").ifBlank { null },
                "${row.attachments} file${if (row.attachments == 1) "" else "s"} attached".takeIf { row.attachments > 0 }
            ).joinToString(" · ")
            if (notes.isNotEmpty()) {
                Text(
                    notes,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (suggested) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        Text(formatAmount(row.amount), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
    }
}

private fun localTime(value: String): String =
    runCatching { Instant.parse(value).atZone(ZoneId.systemDefault()).format(rowDate) }.getOrDefault(value)

private fun statementRows(state: ShareUiState) = state.statements.map {
    CandidateRowData(
        selection = Selection(ShareTab.Transactions, it.id),
        amount = it.amount,
        title = listOfNotNull(it.accountName ?: it.friendName, it.category).joinToString(" · "),
        subtitle = (listOf(localTime(it.createdAt)) + it.tags).joinToString(" · "),
        reasons = it.reasons,
        attachments = it.attachmentCount
    )
}

private fun smsRows(state: ShareUiState) = state.sms.map {
    CandidateRowData(
        selection = Selection(ShareTab.Sms, it.id),
        amount = it.amount,
        title = listOfNotNull(it.merchant, it.bankName).joinToString(" · "),
        subtitle = listOfNotNull(localTime(it.createdAt), it.accountLast4?.let { last4 -> "••$last4" }).joinToString(" · "),
        reasons = it.reasons,
        attachments = it.attachmentCount
    )
}
