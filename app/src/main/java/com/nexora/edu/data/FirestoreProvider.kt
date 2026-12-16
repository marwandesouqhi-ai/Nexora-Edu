package com.nexora.edu.data

import android.content.Context
import android.util.Log
import com.nexora.edu.R
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.firestore.PersistentCacheSettings
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Configures the named Firestore instance with explicit persistent disk cache (100 MB)
 * so repeated screens and offline sessions read from the device cache instead of hitting Firestore servers.
 */
object FirestoreProvider {
    private const val TAG = "FirestoreProvider"
    private const val CACHE_SIZE_BYTES = 100L * 1024L * 1024L // 100 MB
    private val configured = AtomicBoolean(false)

    fun getInstance(context: Context): FirebaseFirestore {
        val databaseId = context.applicationContext.getString(R.string.firestore_database_id)
        val db = FirebaseFirestore.getInstance(databaseId)
        if (configured.compareAndSet(false, true)) {
            try {
                val cacheSettings = PersistentCacheSettings.newBuilder()
                    .setSizeBytes(CACHE_SIZE_BYTES)
                    .build()
                val settings = FirebaseFirestoreSettings.Builder()
                    .setLocalCacheSettings(cacheSettings)
                    .build()
                db.firestoreSettings = settings
            } catch (e: IllegalStateException) {
                // Already initialized earlier in this process; safe to ignore.
                Log.d(TAG, "Firestore settings already initialized: ${e.message}")
            }
        }
        return db
    }
}
