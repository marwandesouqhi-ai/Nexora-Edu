package com.nexora.edu.data

/** A student inside one of their groups: `student.groupName` is that group's name, whatever their main group is. */
data class AttendanceRow(val student: Student, val groupId: String?) {
    val key: String get() = AttendanceSlots.entryKey(student.id, groupId)
}

/**
 * Attendance is recorded per student and group, stored where the teacher site stores it (web-teacher/src/lib/groups.ts).
 * Days recorded before groups had their own entry keep the student id alone, and are read and corrected in place.
 */
object AttendanceSlots {
    private val GROUP_KEY = Regex("^(.+)_(g[0-9a-f]{20})$")

    fun entryKey(studentId: String, groupId: String?): String = if (groupId == null) studentId else "${studentId}_$groupId"

    fun recordId(studentId: String, dateKey: String, groupId: String?): String =
        "${studentId}_$dateKey" + if (groupId == null) "" else "_$groupId"

    /** The student and group of a key in the day sheet. */
    fun splitEntryKey(key: String): Pair<String, String?> =
        GROUP_KEY.matchEntire(key)?.let { it.groupValues[1] to it.groupValues[2] } ?: (key to null)

    /** The key in the day sheet of the entry whose record id is [recordId]. */
    fun entryKeyOf(recordId: String, studentId: String, dateKey: String): String =
        studentId + recordId.removePrefix("${studentId}_$dateKey")

    fun groupNames(students: List<Student>): List<String> =
        students.flatMap { s -> StudentGroups.of(s).map { it.name } }.distinct().sorted()

    /** One row per student and group; with a group chosen, only that group's rows. */
    fun rows(students: List<Student>, group: String? = null): List<AttendanceRow> = students.flatMap { s ->
        val mine = StudentGroups.of(s)
        when {
            mine.isEmpty() -> if (group == null) listOf(AttendanceRow(s, null)) else emptyList()
            else -> mine.filter { group == null || it.name == group }.map { AttendanceRow(s.copy(groupName = it.name), it.id) }
        }
    }

    /** What was recorded for the row that day. [byId] is keyed by the record id. */
    fun find(byId: Map<String, AttendanceRecord>, row: AttendanceRow, dateKey: String): AttendanceRecord? {
        val old = byId[recordId(row.student.id, dateKey, null)]
        if (old != null && old.groupId == null && (row.groupId == null || old.groupName == row.student.groupName)) return old
        return byId[recordId(row.student.id, dateKey, row.groupId)]
    }
}

/** The outcome of marking a whole class present: a part can be saved when the rest is refused. */
data class BulkAttendance(val saved: List<AttendanceRecord>, val failed: Int, val error: Exception?)
