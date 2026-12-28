package com.nexora.edu.push

/** Who the alerts of this phone belong to. The platform owner has none, like on the web. */
sealed interface PushTarget {
    /** A teacher ([ownerUid] is their own account) or an active assistant ([ownerUid] is the teacher). */
    data class Staff(val role: String, val ownerUid: String) : PushTarget

    /** A student or a parent, with the student records they are linked to. */
    data class Account(val recordIds: List<String>) : PushTarget
}

/** The screen an alert opens. */
enum class PushScreen {
    DASHBOARD, STUDENTS, ATTENDANCE, SUBSCRIPTIONS, NOTIFICATIONS, PAYMENT_REVIEW, PAYMENT_METHODS, PLATFORM_BILL,
    ONLINE_PAYMENTS, LESSONS, EXAMS, GROUP_MESSAGES, MARKETPLACE, FINANCE, ASSISTANTS, ACTIVITY, SUPPORT, SETTINGS,

    /** Students and parents. */
    HOME, STUDENT_LESSONS
}

data class PushContent(val title: String, val body: String, val url: String, val tag: String, val lessonId: String, val teacherId: String)

/** An alert the person pressed, until the right screen is ready to open. */
data class PushTap(val url: String, val lessonId: String, val teacherId: String)

/** What the server sends (functions/groupMessages.js, lessons.js, staffNotifications.js, broadcast.js) and what it means here. */
object PushRules {
    private val OUR_HOSTS = setOf("nexoraedu.app", "www.nexoraedu.app", "teachers.nexoraedu.app")
    private val STAFF_SCREENS = mapOf(
        "/dashboard" to PushScreen.DASHBOARD,
        "/students" to PushScreen.STUDENTS,
        "/attendance" to PushScreen.ATTENDANCE,
        "/subscriptions" to PushScreen.SUBSCRIPTIONS,
        "/money" to PushScreen.SUBSCRIPTIONS,
        "/money/online-payments" to PushScreen.ONLINE_PAYMENTS,
        "/money/payment-methods" to PushScreen.PAYMENT_METHODS,
        "/money/platform-bill" to PushScreen.PLATFORM_BILL,
        "/money/earnings" to PushScreen.PLATFORM_BILL,
        "/wallet" to PushScreen.PLATFORM_BILL,
        "/payment-review" to PushScreen.PAYMENT_REVIEW,
        "/lessons" to PushScreen.LESSONS,
        "/online-classes" to PushScreen.LESSONS,
        "/academics" to PushScreen.EXAMS,
        "/exams" to PushScreen.EXAMS,
        "/announcements" to PushScreen.GROUP_MESSAGES,
        "/messages" to PushScreen.GROUP_MESSAGES,
        "/marketplace" to PushScreen.MARKETPLACE,
        "/finance" to PushScreen.FINANCE,
        "/expenses" to PushScreen.FINANCE,
        "/assistants" to PushScreen.ASSISTANTS,
        "/activity" to PushScreen.ACTIVITY,
        "/support" to PushScreen.SUPPORT,
        "/settings" to PushScreen.SETTINGS
    )

    /** Null when there is nothing to show. */
    fun contentOf(data: Map<String, String>): PushContent? {
        val title = data["title"].orEmpty().trim()
        val body = data["body"].orEmpty().trim()
        if (title.isEmpty() && body.isEmpty()) return null
        return PushContent(
            title = title.ifEmpty { "Nexora Edu" },
            body = body,
            url = data["url"].orEmpty().trim(),
            // the same alert sent twice replaces itself instead of showing twice
            tag = data["messageId"].orEmpty().ifBlank { data["tag"].orEmpty() }.ifBlank { "nexora-broadcast" },
            lessonId = data["lessonId"].orEmpty(),
            teacherId = data["teacherId"].orEmpty()
        )
    }

    /** An address outside the platform, opened in the browser. Only https. */
    fun externalUrl(url: String): String? =
        url.takeIf { it.startsWith("https://") && hostOf(it).isNotEmpty() && hostOf(it) !in OUR_HOSTS }

    fun staffScreen(url: String): PushScreen = STAFF_SCREENS[pathOf(url)] ?: PushScreen.NOTIFICATIONS

    fun accountScreen(lessonId: String): PushScreen =
        if (lessonId.isNotBlank()) PushScreen.STUDENT_LESSONS else PushScreen.HOME

    /** Changes only when there is something new to tell the server, so opening the app costs it nothing. */
    fun stateOf(uid: String, target: PushTarget, token: String): String = when (target) {
        is PushTarget.Staff -> listOf(uid, target.role, target.ownerUid, token)
        is PushTarget.Account -> listOf(uid, target.recordIds.distinct().sorted().joinToString(","), token)
    }.joinToString("|")

    private fun hostOf(url: String) =
        url.substringAfter("https://").substringBefore('/').substringBefore('?').substringBefore('#').substringAfterLast('@').substringBefore(':').lowercase()

    private fun pathOf(url: String): String {
        val path = if (url.startsWith("https://")) "/" + url.substringAfter("https://").substringAfter('/', "") else url
        return path.substringBefore('?').substringBefore('#').trimEnd('/')
    }
}
