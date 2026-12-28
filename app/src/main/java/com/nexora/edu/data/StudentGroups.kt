package com.nexora.edu.data

data class StudentGroupRef(val id: String, val name: String)

/** The groups of one student record, as groupsOf / withGroups in web-teacher/src/lib/groups.ts. */
object StudentGroups {
    const val NO_GROUP = "بدون مجموعة"

    fun of(student: Student): List<StudentGroupRef> {
        val names = student.groupNames
        if (names.isNotEmpty()) {
            val ids = student.groupIds.takeIf { it.size == names.size }
            return names.mapIndexed { i, name -> StudentGroupRef(ids?.get(i) ?: ParityUtils.groupIdFor(student.teacherId, name), name) }
        }
        // a record saved before the server filled the lists
        val main = student.groupName.trim()
        if (main.isEmpty() || main == NO_GROUP) return emptyList()
        return listOf(StudentGroupRef(ParityUtils.groupIdFor(student.teacherId, main), main))
    }

    /** The record after addStudentToGroup / removeStudentFromGroup / transferStudentGroup answered. */
    fun applied(student: Student, response: Map<String, Any?>): Student {
        val names = (response["groupNames"] as? List<*>)?.map { it.toString() } ?: return student
        val ids = (response["groupIds"] as? List<*>)?.map { it.toString() }.orEmpty()
        return student.copy(
            groupName = response["groupName"]?.toString() ?: names.firstOrNull() ?: NO_GROUP,
            groupNames = names,
            groupIds = ids
        )
    }
}
