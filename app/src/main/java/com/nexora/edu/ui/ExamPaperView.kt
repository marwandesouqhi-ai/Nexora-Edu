package com.nexora.edu.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ZoomIn
import androidx.compose.material.icons.filled.ZoomOut
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.SubcomposeAsyncImage
import com.nexora.edu.data.SheetExam
import com.nexora.edu.data.SheetFile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.roundToInt

/** The pages of a PDF, drawn one at a time: Android's reader allows no more than one open page. */
internal class PdfPages(private val file: File) {
    private val lock = Mutex()
    private val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    private val renderer = try {
        PdfRenderer(descriptor)
    } catch (e: Exception) {
        descriptor.close()
        file.delete()
        throw e
    }
    private var closed = false
    val count: Int = renderer.pageCount

    suspend fun page(index: Int, widthPx: Int): Bitmap? = withContext(Dispatchers.IO) {
        lock.withLock {
            if (closed) return@withLock null
            renderer.openPage(index).use { page ->
                val height = (widthPx.toLong() * page.height / page.width).toInt().coerceIn(1, MAX_SIDE)
                Bitmap.createBitmap(widthPx, height, Bitmap.Config.ARGB_8888).also {
                    it.eraseColor(Color.WHITE)
                    page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                }
            }
        }
    }

    /** Closes once the page being drawn is finished, without holding up the screen. */
    fun release() {
        CoroutineScope(Dispatchers.IO).launch {
            lock.withLock {
                if (closed) return@withLock
                closed = true
                renderer.close()
                descriptor.close()
                file.delete()
            }
        }
    }

    companion object {
        const val MAX_WIDTH = 1800
        private const val MAX_SIDE = 6000

        suspend fun download(context: Context, url: String): PdfPages = withContext(Dispatchers.IO) {
            // papers left behind when the app was closed in the middle of an exam
            context.cacheDir.listFiles { f -> f.name.startsWith("exam_paper") }?.forEach { it.delete() }
            val file = File.createTempFile("exam_paper", ".pdf", context.cacheDir)
            try {
                val link = URL(url).openConnection() as HttpURLConnection
                link.connectTimeout = 15_000
                link.readTimeout = 30_000
                try {
                    if (link.responseCode != 200) throw IOException("HTTP ${link.responseCode}")
                    link.inputStream.use { input ->
                        file.outputStream().use { out ->
                            val buffer = ByteArray(16 * 1024)
                            var total = 0L
                            while (true) {
                                val n = input.read(buffer)
                                if (n < 0) break
                                total += n
                                if (total > SheetExam.MAX_PDF_BYTES) throw IOException("too large")
                                out.write(buffer, 0, n)
                            }
                        }
                    }
                } finally {
                    link.disconnect()
                }
                PdfPages(file)
            } catch (e: Exception) {
                file.delete()
                throw e
            }
        }
    }
}

private sealed interface PdfState {
    data object Loading : PdfState
    data object Failed : PdfState
    class Ready(val pages: PdfPages) : PdfState
}

/** The exam paper inside the exam screen: page pictures or a PDF, with zoom. */
@Composable
fun ExamPaperView(files: List<SheetFile>, modifier: Modifier = Modifier) {
    var zoom by remember { mutableFloatStateOf(1f) }
    Column(modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("ورقة الامتحان", style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
            IconButton(enabled = zoom > 1f, onClick = { zoom -= 0.5f }) { Icon(Icons.Filled.ZoomOut, "تصغير") }
            IconButton(enabled = zoom < 3f, onClick = { zoom += 0.5f }) { Icon(Icons.Filled.ZoomIn, "تكبير") }
        }
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val pageWidth = maxWidth * zoom
            val pdf = files.firstOrNull { it.isPdf }
            when {
                files.isEmpty() -> Text("لا يوجد ملف للامتحان. تواصل مع المدرس.", Modifier.align(Alignment.Center).padding(16.dp))
                pdf != null -> PdfPaper(pdf.url, pageWidth)
                else -> Paper(files, pageWidth) { file -> PagePicture(file.url) }
            }
        }
    }
}

@Composable
private fun <T> Paper(pages: List<T>, pageWidth: Dp, page: @Composable (T) -> Unit) {
    Box(Modifier.fillMaxSize().horizontalScroll(rememberScrollState())) {
        LazyColumn(Modifier.width(pageWidth), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(pages) { page(it) }
        }
    }
}

@Composable
private fun Waiting() {
    Box(Modifier.fillMaxWidth().heightIn(min = 240.dp), Alignment.Center) { CircularProgressIndicator() }
}

@Composable
private fun LoadFailed(onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text("تعذر تحميل ورقة الامتحان. راجع الإنترنت.")
        OutlinedButton(onClick = onRetry) { Text("إعادة المحاولة") }
    }
}

@Composable
private fun PagePicture(url: String) {
    var attempt by remember(url) { mutableIntStateOf(0) }
    androidx.compose.runtime.key(attempt) {
        SubcomposeAsyncImage(
            model = url,
            contentDescription = "صفحة من الامتحان",
            contentScale = ContentScale.FillWidth,
            loading = { Waiting() },
            error = { LoadFailed { attempt++ } },
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
private fun PdfPaper(url: String, pageWidth: Dp) {
    val context = LocalContext.current
    var attempt by remember(url) { mutableIntStateOf(0) }
    val state by produceState<PdfState>(PdfState.Loading, url, attempt) {
        value = PdfState.Loading
        value = try {
            PdfState.Ready(PdfPages.download(context, url))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            PdfState.Failed
        }
    }
    when (val s = state) {
        PdfState.Loading -> Waiting()
        PdfState.Failed -> LoadFailed { attempt++ }
        is PdfState.Ready -> {
            DisposableEffect(s) { onDispose { s.pages.release() } }
            val widthPx = with(LocalDensity.current) { pageWidth.toPx() }.roundToInt().coerceIn(1, PdfPages.MAX_WIDTH)
            Paper((0 until s.pages.count).toList(), pageWidth) { index ->
                val picture by produceState<Bitmap?>(null, index, widthPx) {
                    value = runCatching { s.pages.page(index, widthPx) }.getOrNull()
                }
                picture?.let {
                    Image(it.asImageBitmap(), "صفحة ${index + 1}", contentScale = ContentScale.FillWidth, modifier = Modifier.fillMaxWidth())
                } ?: Waiting()
            }
        }
    }
}
