package com.nexora.edu.util

import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.SessionChange
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** One class of a day, and how many of its students are on the sheet. */
data class DayClass(
    val key: String,
    val groupName: String,
    val time: String,
    val cancelled: Boolean,
    val extra: Boolean,
    val recorded: Int
)

/** The classes shown above the attendance sheet, by the rules of the teacher site (web-teacher/src/lib/sessions.ts). */
object DayClasses {
    private val DAYS = listOf("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT")

    fun dayOf(dateKey: String): String? {
        val utc = TimeZone.getTimeZone("UTC")
        val date = runCatching { SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = utc }.parse(dateKey) }.getOrNull() ?: return null
        return DAYS[Calendar.getInstance(utc).apply { time = date }.get(Calendar.DAY_OF_WEEK) - 1]
    }

    /** Minutes since midnight of "04:30 م", "16:30" or their Arabic digits. */
    fun minutesOf(time: String): Int {
        val t = time.map { if (it in '٠'..'٩') '0' + (it - '٠') else it }.joinToString("")
        val m = Regex("(\\d{1,2})(?::(\\d{2}))?").find(t) ?: return 0
        var hour = m.groupValues[1].toInt()
        val evening = t.contains('م') || t.contains("pm", ignoreCase = true)
        val morning = t.contains('ص') || t.contains("am", ignoreCase = true)
        if (evening && hour < 12) hour += 12
        if (morning && hour == 12) hour = 0
        return hour * 60 + (m.groupValues[2].toIntOrNull() ?: 0)
    }

    /** A past day shows only what was recorded, so a later change of the timetable never rewrites it. */
    fun of(
        dateKey: String,
        todayKey: String,
        schedules: List<ClassSchedule>,
        changes: List<SessionChange>,
        dayRecords: Collection<AttendanceRecord>
    ): List<DayClass> {
        val recorded = dayRecords.filter { it.groupName.isNotBlank() }.groupingBy { it.groupName }.eachCount()
        val planned = if (dateKey < todayKey) emptyList() else {
            val ofDay = changes.filter { it.dateKey == dateKey }
            val cancelled = ofDay.filter { it.kind == "CANCELLED" }.mapNotNull { it.scheduleId }.toSet()
            val day = dayOf(dateKey)
            val weekly = schedules.filter { it.dayOfWeek == day }
                .map { DayClass(it.id, it.groupName, it.startTime, it.id in cancelled, false, recorded[it.groupName] ?: 0) }
            val extra = ofDay.filter { it.kind == "EXTRA" }
                .map { DayClass(it.id, it.groupName, it.startTime, false, true, recorded[it.groupName] ?: 0) }
            (weekly + extra).sortedBy { minutesOf(it.time) }
        }
        val names = planned.map { it.groupName }.toSet()
        return planned + recorded.filterKeys { it !in names }.map { (name, n) -> DayClass("group_$name", name, "", false, false, n) }
    }
}
