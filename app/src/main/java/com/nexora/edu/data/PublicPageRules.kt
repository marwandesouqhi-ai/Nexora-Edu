package com.nexora.edu.data

/** The teacher's public page, saved the way the teacher site saves it (web-teacher/src/lib/marketplaceApi.ts). */
object PublicPageRules {
    data class Status(val listing: String, val approval: String)

    /** What the app's form shows. An edit sends nothing else, so grades, fees and address typed on the site stay. */
    val EDITED_HERE = setOf(
        "displayName", "bio", "phone", "governorate", "city", "centerName", "minMonthlyFee",
        "listingStatus", "approvalStatus", "submittedForReviewAt", "updatedAt"
    )

    /**
     * A published page stays published. The approval moves only from draft or rejected to pending, when the teacher
     * asks for a review: firestore.rules refuses any other move by a teacher.
     */
    fun next(listing: String?, approval: String?, submit: Boolean): Status {
        val current = approval ?: "draft"
        if (listing == "PUBLISHED") return Status("PUBLISHED", current)
        if (!submit) return Status("DRAFT", current)
        return Status("PENDING_REVIEW", if (current == "draft" || current == "rejected") "pending" else current)
    }
}
