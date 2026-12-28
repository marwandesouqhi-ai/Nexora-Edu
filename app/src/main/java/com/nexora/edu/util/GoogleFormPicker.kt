package com.nexora.edu.util

import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationRequest.ResourceParameter
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.common.api.Scope

/**
 * Google's own picker for one form. Permission `drive.file` opens only the form the teacher picks there,
 * and it signs nobody in to the platform. The token is used once and never stored.
 */
object GoogleFormPicker {
    private const val SCOPE = "https://www.googleapis.com/auth/drive.file"
    private const val FORM_TYPE = "application/vnd.google-apps.form"
    private const val ID = "[A-Za-z0-9_-]{15,128}"
    private val STUDENT_LINK = Regex("/forms/(u/\\d+/)?d/e/|forms\\.gle/", RegexOption.IGNORE_CASE)
    private val EDIT_LINK = Regex("/forms/(?:u/\\d+/)?d/($ID)(?:[/?#]|$)", RegexOption.IGNORE_CASE)

    class Picked(val formId: String, val token: String)

    /** The account is always asked for: the forms are often on another account than the teacher's sign-in. */
    fun request(formId: String?): AuthorizationRequest = AuthorizationRequest.builder()
        .setRequestedScopes(listOf(Scope(SCOPE)))
        .setOptOutIncludingGrantedScopes(true)
        .setPrompt(AuthorizationRequest.Prompt.CONSENT or AuthorizationRequest.Prompt.SELECT_ACCOUNT)
        .addResourceParameter(ResourceParameter.PICKER_OAUTH_TRIGGER, "true")
        .addResourceParameter(ResourceParameter.PICKER_MIMETYPES, FORM_TYPE)
        .apply { if (formId != null) addResourceParameter(ResourceParameter.PICKER_FILE_IDS, formId) }
        .build()

    fun picked(result: AuthorizationResult): Picked {
        val token = result.accessToken
        require(!token.isNullOrBlank()) { "محتاجين موافقتك عشان نقرأ النموذج اللي هتختاره بس. حاول مرة أخرى ووافق على الإذن." }
        val id = result.tokenResponseParams?.getString("picked_file_ids")?.split(',')?.firstOrNull { it.isNotBlank() }?.trim()
        require(id != null) { "ما اخترتش نموذج. حاول تاني واختار النموذج من القايمة، ولو القايمة ما ظهرتش حدّث خدمات Google Play." }
        return Picked(id, token)
    }

    /** The ID inside an edit link, or a message that explains which link is needed. */
    fun formIdFromLink(raw: String): String {
        val input = raw.trim()
        require(!STUDENT_LINK.containsMatchIn(input)) { "ده رابط الطلاب. افتح النموذج للتعديل وانسخ الرابط من شريط العنوان، وهيكون فيه /edit." }
        val id = EDIT_LINK.find(input)?.groupValues?.get(1) ?: input.takeIf { Regex(ID).matches(it) }
        return requireNotNull(id) { "الرابط ده مش رابط نموذج Google. مثال: https://docs.google.com/forms/d/.../edit" }
    }
}
