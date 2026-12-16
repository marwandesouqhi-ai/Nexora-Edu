package com.nexora.edu.security

import android.util.Base64
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Per-workspace authenticated field encryption using AES-256-GCM.
 * Each teacher workspace owns an isolated 256-bit key stored strictly under /workspace_keys/{teacherId}.
 */
object WorkspaceCrypto {
    private const val PREFIX = "enc:v1:"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val IV_LENGTH_BYTES = 12
    private const val TAG_LENGTH_BITS = 128

    fun generateKeyBase64(): String {
        val keyGen = KeyGenerator.getInstance("AES")
        keyGen.init(256, SecureRandom())
        val secretKey = keyGen.generateKey()
        return Base64.encodeToString(secretKey.encoded, Base64.NO_WRAP)
    }

    fun decodeKey(base64Key: String): SecretKey? = runCatching {
        val raw = Base64.decode(base64Key, Base64.NO_WRAP)
        if (raw.size != 32) return null
        SecretKeySpec(raw, "AES")
    }.getOrNull()

    fun encryptOrPlain(plaintext: String?, key: SecretKey?): String? {
        val clean = plaintext?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        if (key == null) return clean
        if (clean.startsWith(PREFIX)) return clean
        return runCatching {
            val iv = ByteArray(IV_LENGTH_BYTES)
            SecureRandom().nextBytes(iv)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(TAG_LENGTH_BITS, iv))
            val ciphertext = cipher.doFinal(clean.toByteArray(Charsets.UTF_8))
            val ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP)
            val ctB64 = Base64.encodeToString(ciphertext, Base64.NO_WRAP)
            "$PREFIX$ivB64:$ctB64"
        }.getOrDefault(clean)
    }

    fun decryptIfEncrypted(value: String?, key: SecretKey?): String? {
        if (value.isNullOrBlank()) return value
        if (!value.startsWith(PREFIX)) return value
        if (key == null) return "•••••• (مشفر)"
        return runCatching {
            val payload = value.removePrefix(PREFIX)
            val parts = payload.split(":")
            if (parts.size != 2) return "•••••• (مشفر)"
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_LENGTH_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        }.getOrDefault("•••••• (مشفر)")
    }
}
