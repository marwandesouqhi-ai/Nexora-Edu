package com.nexora.edu

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.nexora.edu.data.CenterBranding
import com.nexora.edu.data.CenterLogo
import com.nexora.edu.data.WorkspaceIdentity
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.random.Random

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CenterBrandingTest {
    private val logo = "data:image/png;base64,AAAA"

    @Test
    fun `what is saved reads back, and the colour set elsewhere stays`() {
        val saved = CenterBranding(" سنتر النور ", " ", logo, "#112233").toDoc()
        assertEquals(mapOf("centerName" to "سنتر النور", "tagline" to null, "logoDataUrl" to logo, "accentColor" to "#112233"), saved)
        assertEquals(CenterBranding("سنتر النور", "", logo, "#112233"), CenterBranding.fromDoc(saved))
    }

    @Test
    fun `nothing left means the default look`() {
        assertNull(CenterBranding(centerName = "  ", accentColor = "#112233").toDoc())
        assertEquals(CenterBranding(), CenterBranding.fromDoc(null))
    }

    @Test
    fun `a logo that is not a picture inside the record is ignored`() {
        listOf("https://example.com/a.png", "data:image/svg+xml;base64,AAAA", "data:text/html;base64,AAAA").forEach {
            assertNull(CenterBranding.fromDoc(mapOf("logoDataUrl" to it)).logoDataUrl)
        }
        assertNull(CenterLogo.toBitmap("data:image/png;base64,not a picture"))
    }

    @Test
    fun `a suspended workspace shows the platform name`() {
        val identity = WorkspaceIdentity("TCH-ABCDE", suspended = true, branding = CenterBranding("سنتر النور"))
        assertEquals("", identity.shown.centerName)
        assertEquals("سنتر النور", identity.copy(suspended = false).shown.centerName)
    }

    @Test
    fun `a big photo becomes a small logo the rules accept`() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val random = Random(1)
        val photo = Bitmap.createBitmap(IntArray(1200 * 900) { random.nextInt() or (0xFF shl 24) }, 1200, 900, Bitmap.Config.ARGB_8888)
        val file = File(context.cacheDir, "photo.png").apply { outputStream().use { photo.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        val dataUrl = CenterLogo.fromPicture(context, Uri.fromFile(file))
        assertTrue("${dataUrl.length}", dataUrl.length <= 120_000)
        val shown = CenterLogo.toBitmap(dataUrl)!!
        assertEquals(400 to 300, shown.width to shown.height)
    }
}
