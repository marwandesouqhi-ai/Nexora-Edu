package com.nexora.edu.data

import com.google.firebase.Timestamp
import java.util.Date

/** Everything the parent's tabs show, built from student_dashboards: the only copy a parent is allowed to read. */
data class GuardianPortalData(
    val children: List<Student> = emptyList(),
    val attendance: List<AttendanceRecord> = emptyList(),
    val subscriptions: List<Subscription> = emptyList(),
    val exams: List<ExamResult> = emptyList()
)

data class GuardianAgendaData(
    val schedules: List<ClassSchedule> = emptyList(),
    val materials: List<StudyMaterial> = emptyList(),
    val announcements: List<GroupAnnouncement> = emptyList()
)

object GuardianPortalMapper {

    fun fromDashboards(docs: List<StudentDashboardDoc>): GuardianPortalData {
        val severalChildren = docs.size > 1
        // the attendance and payment tabs list all children together, so each row says whose it is
        fun label(doc: StudentDashboardDoc, group: String) =
            if (severalChildren) listOf(doc.studentName, group).filter { it.isNotBlank() }.joinToString(" • ") else group

        return GuardianPortalData(
            children = docs.map { d ->
                Student(
                    id = d.studentId,
                    teacherId = d.teacherId,
                    teacherName = d.teacherName,
                    subject = d.subject,
                    fullName = d.studentName,
                    gradeLevel = d.gradeLevel,
                    groupName = d.groupNames.joinToString("، "),
                    monthlyFee = d.monthlyFee,
                    currency = d.currency,
                    status = if (d.active) StudentStatus.ACTIVE.name else StudentStatus.INACTIVE.name
                )
            },
            attendance = docs.flatMap { d ->
                d.attendance.map { a ->
                    AttendanceRecord(
                        id = "${d.studentId}_${a.id}",
                        teacherId = d.teacherId,
                        studentId = d.studentId,
                        studentName = d.studentName,
                        groupName = label(d, a.groupName),
                        dateKey = a.dateKey,
                        status = a.status,
                        checkInTime = a.checkIn.ifBlank { null },
                        checkOutTime = a.checkOut.ifBlank { null }
                    )
                }
            }.sortedByDescending { it.dateKey },
            subscriptions = docs.flatMap { d ->
                d.charges.map { c ->
                    val paid = c.status == SubscriptionStatus.PAID.name
                    Subscription(
                        id = "${d.studentId}_${c.id}",
                        teacherId = d.teacherId,
                        studentId = d.studentId,
                        studentName = d.studentName,
                        groupName = label(d, c.groupName),
                        monthKey = c.monthKey,
                        monthLabel = c.monthLabel,
                        amount = c.amount,
                        originalAmount = c.originalAmount,
                        discount = c.discount,
                        paidAmount = if (paid) c.amount else 0.0,
                        currency = d.currency,
                        status = c.status,
                        paymentMethod = c.method.ifBlank { null },
                        paidDateLabel = c.paidDate.ifBlank { null }
                    )
                }
            }.sortedByDescending { it.monthKey },
            exams = docs.flatMap { d ->
                d.exams.map { e ->
                    ExamResult(
                        id = "${d.studentId}_${e.id}",
                        teacherId = d.teacherId,
                        studentId = d.studentId,
                        studentName = d.studentName,
                        groupName = label(d, e.groupName),
                        examTitle = e.title,
                        score = e.score,
                        maxScore = e.max,
                        examDateLabel = e.date,
                        notes = e.notes.ifBlank { null }
                    )
                }
            }
        )
    }

    /** Two children in one group get the same lesson, file or message: it is shown once. */
    fun fromAgendas(items: List<Pair<Student, StudentAgenda>>): GuardianAgendaData = GuardianAgendaData(
        schedules = items.flatMap { (child, agenda) ->
            agenda.schedule.map { s ->
                ClassSchedule(
                    id = s.id,
                    teacherId = child.teacherId,
                    teacherName = child.teacherName,
                    groupName = s.groupName,
                    dayOfWeek = s.dayOfWeek,
                    startTime = s.startTime,
                    endTime = s.endTime.ifBlank { null },
                    location = s.location.ifBlank { null },
                    notes = s.notes.ifBlank { null }
                )
            }
        }.distinctBy { it.id },
        materials = items.flatMap { (child, agenda) ->
            agenda.materials.map { m ->
                StudyMaterial(
                    id = m.id,
                    teacherId = child.teacherId,
                    teacherName = child.teacherName,
                    groupName = m.groupName,
                    materialType = m.type,
                    title = m.title,
                    description = m.description.ifBlank { null },
                    resourceUrl = m.url.ifBlank { null },
                    dueDateLabel = m.dueDate.ifBlank { null }
                )
            }
        }.distinctBy { it.id },
        announcements = items.flatMap { (child, agenda) ->
            agenda.messages.map { m ->
                GroupAnnouncement(
                    id = m.id,
                    teacherId = child.teacherId,
                    senderName = m.sender,
                    groupName = m.groupName,
                    title = m.title,
                    body = m.body,
                    createdAt = if (m.atMs > 0L) Timestamp(Date(m.atMs)) else null
                )
            }
        }.distinctBy { it.id }.sortedByDescending { it.createdAt?.seconds ?: 0L }
    )
}
