package com.nexora.edu

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.LayoutDirection
import androidx.test.core.app.ApplicationProvider
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.nexora.edu.data.ExamQuestion
import com.nexora.edu.data.StartedExam
import com.nexora.edu.ui.BubbleSheetExamScreen
import com.nexora.edu.ui.ImportSource
import com.nexora.edu.ui.OnlineExamRunnerScreen
import com.nexora.edu.ui.QuestionImportScreen
import com.nexora.edu.ui.theme.FaslyTheme
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** The exam screens open, explain what is missing, and take an answer. Pictures go to app/build/tmp/screens. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ExamScreensTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    /** Made-up settings: these tests never reach the real project. */
    @Before
    fun firebase() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        if (FirebaseApp.getApps(context).isEmpty()) {
            FirebaseApp.initializeApp(context, FirebaseOptions.Builder().setProjectId("demo-test").setApplicationId("1:1:android:1").setApiKey("demo").build())
        }
    }

    private fun show(content: @Composable () -> Unit) = rule.setContent {
        FaslyTheme { CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl, content = content) }
    }

    private fun picture(name: String) {
        val file = File("build/tmp/screens/$name.png").apply { parentFile!!.mkdirs() }
        rule.runOnUiThread {
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    @Test
    fun `a paper exam asks for its title and pages first`() {
        show { BubbleSheetExamScreen("T1", "علوم", listOf("سبت 5"), {}, {}, {}) }
        rule.onNodeWithText("التالي").performClick()
        rule.onNodeWithText("اكتب عنوان الامتحان").assertIsDisplayed()
        rule.onNodeWithText("عنوان الامتحان").performTextInput("امتحان الشهر")
        rule.onNodeWithText("التالي").performClick()
        rule.onNodeWithText("ارفع صور الأسئلة").assertIsDisplayed()
        picture("sheet")
    }

    @Test
    fun `importing starts with the file or the form`() {
        show { QuestionImportScreen(ImportSource.EXCEL, "T1", "علوم", emptyList(), {}, {}, {}) }
        rule.onNodeWithText("اختيار ملف Excel").assertIsDisplayed()
        picture("excel")
    }

    @Test
    fun `a students' link is explained before Google opens`() {
        show { QuestionImportScreen(ImportSource.GOOGLE_FORM, "T1", "علوم", emptyList(), {}, {}, {}) }
        rule.onNodeWithText("أو الصق رابط التعديل").performTextInput("https://forms.gle/abc")
        rule.onNodeWithText("فتح النموذج").performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithText("ده رابط الطلاب", substring = true).fetchSemanticsNodes().isNotEmpty() }
        picture("form")
    }

    @Test
    fun `the student sees the paper above the answer sheet`() {
        rule.mainClock.autoAdvance = false
        val now = System.currentTimeMillis()
        val exam = StartedExam(
            serverNowMs = now, examId = "e", studentId = "s", title = "امتحان الشهر", mode = "sheet", expiresAtMs = now + 3_600_000, startedAtMs = now,
            questions = listOf(
                ExamQuestion("s1", "mcq", 1.0, options = listOf("أ", "ب", "ج", "د"), number = 1),
                ExamQuestion("s2", "tf", 2.0, number = 2)
            )
        )
        show { OnlineExamRunnerScreen("T1", exam, {}, {}) }
        rule.mainClock.advanceTimeBy(500)
        rule.onNodeWithText("لا يوجد ملف للامتحان", substring = true).assertIsDisplayed()
        rule.onNodeWithText("السؤال 1 (1 درجة)").assertIsDisplayed()
        rule.onNodeWithText("ب").performClick()
        rule.mainClock.advanceTimeBy(500)
        rule.onNodeWithText("ورقة الإجابة: 1 من 2").assertIsDisplayed()
        picture("student")
    }
}
