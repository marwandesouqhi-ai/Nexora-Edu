package com.nexora.edu.data

import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale

/**
 * What a month still costs and the date format the payCharge function takes.
 * MUST match settlePartPaid / payCharge in functions/enrollment.js: a month is paid in full or not at all.
 */
object PaymentRules {
    private const val KEY_FORMAT = "yyyy-MM-dd"
    private const val SHORT_FORMAT = "dd/MM/yyyy"
    private val KEY_REGEX = Regex("^20\\d{2}-\\d{2}-\\d{2}$")
    private val SHORT_REGEX = Regex("^(\\d{1,2})[/\\-.](\\d{1,2})[/\\-.](20\\d{2})$")

    /** [priorPaid]: paid earlier in the month, before full payment became the rule. It is not asked for again. */
    data class Due(val amount: Double, val priorPaid: Double)

    fun dueFor(monthlyFee: Double, charge: Subscription?): Due {
        if (charge == null) return Due(round2(monthlyFee.coerceAtLeast(0.0)), 0.0)
        if (charge.statusEnum != SubscriptionStatus.PARTIAL) return Due(round2(charge.amount), charge.priorPaid)
        val original = round2(charge.originalAmount ?: charge.amount)
        val agreed = round2(charge.discount).coerceIn(0.0, original)
        val prior = round2(charge.paidAmount).coerceIn(0.0, round2(original - agreed))
        return Due(round2(original - agreed - prior), prior)
    }

    /** What the server writes for the part of the month paid before full payment became the rule. */
    const val PRIOR_REASON = "مدفوع قبل كده"

    /** The month as the teacher agreed it: the fee, what was paid of it earlier, and the discount with its reason. */
    data class Terms(val original: Double, val priorPaid: Double, val discount: Double, val reason: String) {
        /** The most that can be asked for, before any discount. */
        val askable: Double get() = round2(original - priorPaid)
    }

    /** What is sent to the server: [off] is everything taken off the fee, the part paid earlier included. */
    data class Deal(val amount: Double, val priorPaid: Double, val off: Double, val offReason: String, val changed: Boolean)

    fun termsFor(monthlyFee: Double, charge: Subscription?): Terms {
        if (charge == null) return Terms(round2(monthlyFee.coerceAtLeast(0.0)), 0.0, 0.0, "")
        val original = round2(charge.originalAmount ?: charge.amount)
        val partial = charge.statusEnum == SubscriptionStatus.PARTIAL
        val prior = if (partial) dueFor(monthlyFee, charge).priorPaid else round2(charge.priorPaid).coerceIn(0.0, original)
        val discount = round2(if (partial) charge.discount else charge.discount - prior).coerceIn(0.0, round2(original - prior))
        val reason = charge.discountReason.orEmpty().split(" + ")
            .filter { it.isNotBlank() && !(prior > 0.0 && it == PRIOR_REASON) }
            .joinToString(" + ")
        return Terms(original, prior, discount, reason)
    }

    /** The typed discount, in Latin or Arabic digits. Empty means none; null when it is not a number. */
    fun parseDiscount(text: String): Double? {
        val latin = text.trim().map { c -> c.digitToIntOrNull()?.digitToChar() ?: if (c == '٫' || c == ',') '.' else c }.joinToString("")
        if (latin.isEmpty()) return 0.0
        return latin.takeIf { Regex("^\\d{1,7}(\\.\\d{1,2})?$").matches(it) }?.toDouble()
    }

    /** Null when the discount is not between zero and what is asked for. */
    fun dealFor(terms: Terms, discount: Double?, reason: String): Deal? {
        if (discount == null || discount < 0.0 || discount > terms.askable) return null
        val clean = reason.trim().take(200)
        return Deal(
            amount = round2(terms.askable - discount),
            priorPaid = terms.priorPaid,
            off = round2(discount + terms.priorPaid),
            offReason = listOfNotNull(
                clean.takeIf { discount > 0.0 && it.isNotEmpty() },
                PRIOR_REASON.takeIf { terms.priorPaid > 0.0 }
            ).joinToString(" + "),
            changed = round2(discount) != terms.discount || (discount > 0.0 && clean != terms.reason)
        )
    }

    /** What is still owed of the month: nothing once it is paid. */
    fun owed(monthlyFee: Double, charge: Subscription?): Double =
        if (charge?.statusEnum == SubscriptionStatus.PAID) 0.0 else dueFor(monthlyFee, charge).amount

    /** The charge once its payment was cancelled, as writeCancel leaves it on the server. */
    fun withoutPayment(charge: Subscription): Subscription = charge.copy(
        status = SubscriptionStatus.UNPAID.name,
        paidAmount = charge.priorPaid,
        paymentMethod = null,
        paidDateLabel = null,
        paymentId = null,
        receiptNumber = null
    )

    /** This month's unpaid charge after the fee changed, as writeFeeOnCharge does on the server. A paid month stays. */
    fun withNewFee(charge: Subscription, fee: Double): Subscription {
        if (charge.statusEnum == SubscriptionStatus.PAID) return charge
        val prior = dueFor(fee, charge).priorPaid
        val off = if (charge.statusEnum == SubscriptionStatus.PARTIAL) charge.discount + prior else charge.discount
        val discount = round2(off).coerceIn(0.0, fee)
        return charge.copy(
            originalAmount = fee,
            discount = discount,
            priorPaid = prior,
            paidAmount = prior,
            amount = round2(fee - discount),
            status = SubscriptionStatus.UNPAID.name
        )
    }

    /** Accepts 28/12/2026 or 2026-12-28 (Arabic digits too). Null when it is not a real day or is after [todayKey]. */
    fun toPaidDateKey(input: String, todayKey: String = ParityUtils.cairoTodayDateKey()): String? {
        val text = input.trim().map { c -> c.digitToIntOrNull()?.digitToChar() ?: c }.joinToString("")
        val key = SHORT_REGEX.matchEntire(text)?.destructured?.let { (d, m, y) ->
            "$y-${m.padStart(2, '0')}-${d.padStart(2, '0')}"
        } ?: text
        if (!KEY_REGEX.matches(key) || parse(KEY_FORMAT, key) == null || key > todayKey) return null
        return key
    }

    /** 2026-12-28 -> 28/12/2026, the way dates are typed in the payment window. */
    fun toShortDate(dateKey: String): String =
        parse(KEY_FORMAT, dateKey)?.let { SimpleDateFormat(SHORT_FORMAT, Locale.US).format(it) } ?: dateKey

    fun formatAmount(value: Double): String =
        if (value % 1.0 == 0.0) value.toLong().toString() else round2(value).toString()

    fun round2(value: Double): Double = Math.round(value * 100.0) / 100.0

    private fun parse(pattern: String, text: String) =
        SimpleDateFormat(pattern, Locale.US).apply { isLenient = false }.parse(text, ParsePosition(0))
}
