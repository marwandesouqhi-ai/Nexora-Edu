package com.nexora.edu.push

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.nexora.edu.MainActivity
import com.nexora.edu.R
import kotlinx.coroutines.runBlocking

/** The server sends data only, so this runs for every alert, also when the app is closed. */
class NexoraMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        if (!PushAlerts.mayShow(this) || !PushAlerts.isAllowed(this)) return
        PushRules.contentOf(message.data)?.let { show(this, it) }
    }

    override fun onNewToken(token: String) {
        // a worker thread of Firebase, which waits for this to end
        runBlocking { PushAlerts.addressChanged(applicationContext, token) }
    }

    companion object {
        private const val CHANNEL = "nexora_alerts"
        const val ACTION = "com.nexora.edu.OPEN_ALERT"
        const val EXTRA_URL = "nexora_alert_url"
        const val EXTRA_LESSON = "nexora_alert_lesson"
        const val EXTRA_TEACHER = "nexora_alert_teacher"

        fun createChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val channel = NotificationChannel(CHANNEL, context.getString(R.string.push_channel_name), NotificationManager.IMPORTANCE_HIGH)
            channel.description = context.getString(R.string.push_channel_description)
            context.getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }

        @SuppressLint("MissingPermission") // isAllowed was checked by the caller
        private fun show(context: Context, content: PushContent) {
            createChannel(context)
            val open = Intent(context, MainActivity::class.java)
                .setAction(ACTION)
                .setData(Uri.Builder().scheme("nexora-alert").authority("open").appendPath(content.tag).build()) // keeps alerts apart
                .putExtra(EXTRA_URL, content.url)
                .putExtra(EXTRA_LESSON, content.lessonId)
                .putExtra(EXTRA_TEACHER, content.teacherId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val notification = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(ContextCompat.getColor(context, R.color.notification_accent))
                .setContentTitle(content.title)
                .setContentText(content.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(content.body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .setContentIntent(tap)
                .build()
            NotificationManagerCompat.from(context).notify(content.tag, 0, notification)
        }
    }
}
