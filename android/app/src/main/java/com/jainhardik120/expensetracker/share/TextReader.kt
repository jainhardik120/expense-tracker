package com.jainhardik120.expensetracker.share

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import com.google.android.gms.tasks.Task
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.jainhardik120.expensetracker.data.entity.OcrBox
import com.jainhardik120.expensetracker.data.entity.OcrLine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class ReadFile(val lines: List<OcrLine>, val preview: Bitmap?)

object TextReader {
    private const val MAX_IMAGE_SIDE = 2400
    private const val PDF_PAGE_WIDTH = 1400
    private const val PDF_PAGES = 2

    private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    suspend fun read(context: Context, uri: Uri, mimeType: String): ReadFile =
        if (mimeType == "application/pdf") readPdf(context, uri) else readImage(context, uri)

    private suspend fun readImage(context: Context, uri: Uri): ReadFile {
        val bitmap = withContext(Dispatchers.IO) { decodeScaled(context, uri) } ?: return ReadFile(emptyList(), null)
        return ReadFile(recognize(bitmap, 0), bitmap)
    }

    private suspend fun readPdf(context: Context, uri: Uri): ReadFile {
        val pages = withContext(Dispatchers.IO) {
            context.contentResolver.openFileDescriptor(uri, "r")?.use { descriptor ->
                PdfRenderer(descriptor).use { renderer ->
                    (0 until minOf(renderer.pageCount, PDF_PAGES)).map { index ->
                        renderer.openPage(index).use { page ->
                            val height = page.height * PDF_PAGE_WIDTH / page.width
                            Bitmap.createBitmap(PDF_PAGE_WIDTH, height, Bitmap.Config.ARGB_8888).also {
                                it.eraseColor(Color.WHITE)
                                page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                            }
                        }
                    }
                }
            }.orEmpty()
        }
        var offset = 0
        val lines = pages.flatMap { page ->
            recognize(page, offset).also { offset += page.height }
        }
        return ReadFile(lines, pages.firstOrNull())
    }

    private fun decodeScaled(context: Context, uri: Uri): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_IMAGE_SIDE) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        return context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
    }

    private suspend fun recognize(bitmap: Bitmap, offset: Int): List<OcrLine> {
        val text = recognizer.process(InputImage.fromBitmap(bitmap, 0)).await()
        return text.textBlocks.flatMap { block ->
            block.lines.map { line ->
                val box = line.boundingBox
                OcrLine(
                    text = line.text,
                    box = box?.let { OcrBox(it.left, it.top + offset, it.right, it.bottom + offset) }
                )
            }
        }
    }

    private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { continuation ->
        addOnSuccessListener { continuation.resume(it) }
        addOnFailureListener { continuation.resumeWithException(it) }
    }
}
