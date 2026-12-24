package com.jainhardik120.expensetracker.data.entity

import kotlinx.serialization.Serializable

@Serializable
data class OcrBox(val left: Int, val top: Int, val right: Int, val bottom: Int)

@Serializable
data class OcrLine(val text: String, val box: OcrBox? = null)

@Serializable
data class AttachmentReading(
    val amount: Double? = null,
    val date: String? = null,
    val time: String? = null,
    val cardLast4: String? = null,
    val reference: String? = null,
    val merchant: String? = null,
    val capturedAt: String? = null
)

@Serializable
data class AttachmentMatchBody(
    val lines: List<OcrLine> = emptyList(),
    val pdf: String? = null,
    val fileName: String? = null,
    val capturedAt: String? = null,
    val reading: AttachmentReading? = null,
    val query: String? = null,
    val timeZone: String? = null
)

@Serializable
data class StatementCandidate(
    val id: String,
    val statementKind: String,
    val amount: Double,
    val createdAt: String,
    val accountName: String? = null,
    val friendName: String? = null,
    val category: String,
    val tags: List<String> = emptyList(),
    val attachmentCount: Int = 0,
    val score: Int = 0,
    val reasons: List<String> = emptyList()
)

@Serializable
data class SmsCandidate(
    val id: String,
    val amount: Double,
    val type: String,
    val merchant: String? = null,
    val bankName: String,
    val accountLast4: String? = null,
    val createdAt: String,
    val attachmentCount: Int = 0,
    val score: Int = 0,
    val reasons: List<String> = emptyList()
)

@Serializable
data class AttachmentSuggestion(val kind: String, val id: String)

@Serializable
data class AttachmentMatchResponse(
    val reading: AttachmentReading,
    val statements: List<StatementCandidate> = emptyList(),
    val sms: List<SmsCandidate> = emptyList(),
    val suggestion: AttachmentSuggestion? = null
)

@Serializable
data class CreateAttachmentBody(
    val statementId: String? = null,
    val smsNotificationId: String? = null,
    val fileName: String,
    val mimeType: String,
    val data: String,
    val reading: AttachmentReading? = null,
    val text: String? = null
)

@Serializable
data class CreateAttachmentResult(val id: String, val duplicate: Boolean = false)
