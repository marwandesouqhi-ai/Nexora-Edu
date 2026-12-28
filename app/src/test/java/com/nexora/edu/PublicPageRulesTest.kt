package com.nexora.edu

import com.nexora.edu.data.PublicPageRules
import com.nexora.edu.data.PublicPageRules.Status
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PublicPageRulesTest {
    @Test
    fun savingKeepsTheApproval() {
        assertEquals(Status("DRAFT", "draft"), PublicPageRules.next(null, null, false))
        for (a in listOf("draft", "pending", "rejected", "approved")) {
            assertEquals(Status("DRAFT", a), PublicPageRules.next("PENDING_REVIEW", a, false))
        }
    }

    @Test
    fun askingForReviewMovesOnlyDraftAndRejected() {
        assertEquals(Status("PENDING_REVIEW", "pending"), PublicPageRules.next(null, null, true))
        assertEquals(Status("PENDING_REVIEW", "pending"), PublicPageRules.next("REJECTED", "rejected", true))
        assertEquals(Status("PENDING_REVIEW", "pending"), PublicPageRules.next("PENDING_REVIEW", "pending", true))
        assertEquals(Status("PENDING_REVIEW", "approved"), PublicPageRules.next("HIDDEN", "approved", true))
    }

    @Test
    fun aPublishedPageStaysInTheDirectory() {
        for (submit in listOf(true, false)) {
            assertEquals(Status("PUBLISHED", "approved"), PublicPageRules.next("PUBLISHED", "approved", submit))
        }
    }

    @Test
    fun anEditLeavesWhatTheFormDoesNotShow() {
        for (k in listOf("subjects", "gradeLevels", "serviceModes", "onlineMonthlyFee", "offlineMonthlyFee", "addressHint", "onlinePlatform", "currency")) {
            assertFalse(k, k in PublicPageRules.EDITED_HERE)
        }
        assertTrue("bio" in PublicPageRules.EDITED_HERE)
    }
}
