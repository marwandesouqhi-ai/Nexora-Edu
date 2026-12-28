package com.nexora.edu

import com.nexora.edu.data.CenterBranding
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.Student
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.util.QrCodeHelper
import com.nexora.edu.util.TelegramBotShareHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PaymentTermsTest {
    private val unpaid = Subscription(amount = 200.0, originalAmount = 200.0, status = SubscriptionStatus.UNPAID.name)

    @Test
    fun `a discount lowers what is asked for`() {
        val deal = PaymentRules.dealFor(PaymentRules.termsFor(200.0, null), 50.0, " أخوات ")!!
        assertEquals(PaymentRules.Deal(150.0, 0.0, 50.0, "أخوات", true), deal)
        val saved = unpaid.copy(amount = 150.0, discount = 50.0, discountReason = "أخوات")
        val terms = PaymentRules.termsFor(200.0, saved)
        assertEquals(PaymentRules.Terms(200.0, 0.0, 50.0, "أخوات"), terms)
        assertFalse(PaymentRules.dealFor(terms, 50.0, "أخوات")!!.changed)
        assertTrue(PaymentRules.dealFor(terms, 0.0, "")!!.changed)
        assertEquals(150.0, PaymentRules.owed(200.0, saved), 0.0)
    }

    @Test
    fun `what was paid earlier is kept apart from the discount`() {
        val charge = unpaid.copy(amount = 100.0, discount = 100.0, priorPaid = 80.0, discountReason = "أخوات + ${PaymentRules.PRIOR_REASON}")
        val terms = PaymentRules.termsFor(200.0, charge)
        assertEquals(PaymentRules.Terms(200.0, 80.0, 20.0, "أخوات"), terms)
        val deal = PaymentRules.dealFor(terms, 30.0, "أخوات")!!
        assertEquals(PaymentRules.Deal(90.0, 80.0, 110.0, "أخوات + ${PaymentRules.PRIOR_REASON}", true), deal)
        assertNull(PaymentRules.dealFor(terms, 120.5, ""))
        assertNull(PaymentRules.dealFor(terms, null, ""))
    }

    @Test
    fun `the typed discount is a plain amount`() {
        assertEquals(listOf(0.0, 25.5, 25.0), listOf("", "٢٥٫٥", "25").map { PaymentRules.parseDiscount(it) })
        listOf("-5", "abc", "1.234").forEach { assertNull(PaymentRules.parseDiscount(it)) }
    }

    @Test
    fun `a cancelled payment is owed again`() {
        val paid = unpaid.copy(status = SubscriptionStatus.PAID.name, paidAmount = 200.0, paymentId = "p", receiptNumber = "R-1")
        assertEquals(0.0, PaymentRules.owed(200.0, paid), 0.0)
        val back = PaymentRules.withoutPayment(paid)
        assertNull(back.receiptNumber)
        assertEquals(200.0, PaymentRules.owed(200.0, back), 0.0)
    }

    @Test
    fun `the card carries the stored number and the centre's name`() {
        val student = Student(id = "s1", teacherId = "T1", fullName = "طالب", cardId = "NX-ABCDE-12345")
        assertEquals("NX-ABCDE-12345", QrCodeHelper.buildStudentQrPayload(student))
        assertTrue(QrCodeHelper.buildStudentQrPayload(student.copy(cardId = null)).startsWith("NX-"))
        val plain = TelegramBotShareHelper.generateBrandedQrCardBitmap(student, "أ. علي", "علوم", CenterBranding())!!
        val named = TelegramBotShareHelper.generateBrandedQrCardBitmap(student, "أ. علي", "علوم", CenterBranding(centerName = "سنتر النور"))!!
        assertFalse(plain.sameAs(named))
        // a damaged logo must not stop the card
        TelegramBotShareHelper.generateBrandedQrCardBitmap(student, "أ. علي", "علوم", CenterBranding(logoDataUrl = "data:image/png;base64,AAAA"))!!
    }
}
