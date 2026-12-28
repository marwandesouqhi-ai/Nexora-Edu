package com.nexora.edu.push

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.nexora.edu.R
import kotlinx.coroutines.launch

private fun openAlertSettings(context: Context) {
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    }
    try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        // the message on the screen already says where to go
    }
}

/** Turns alerts on: the phone's own question first when it is needed, then the server is told. */
@Composable
private fun rememberTurnOn(uid: String, target: PushTarget, onMessage: (String) -> Unit, onChanged: () -> Unit): () -> Unit {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val done by rememberUpdatedState(onChanged)
    val say by rememberUpdatedState(onMessage)
    val current by rememberUpdatedState(target)
    val finish: () -> Unit = {
        if (!PushAlerts.isAllowed(context)) {
            PushAlerts.setWanted(context, uid, false)
            say(context.getString(R.string.push_blocked))
            openAlertSettings(context)
            done()
        } else {
            PushAlerts.setWanted(context, uid, true)
            done()
            scope.launch {
                val result = PushAlerts.sync(context, uid, current)
                val waiting = (current as? PushTarget.Account)?.recordIds?.isEmpty() == true
                say(
                    context.getString(
                        when {
                            result.isFailure -> R.string.push_failed
                            waiting -> R.string.push_waiting
                            else -> R.string.push_enabled
                        }
                    )
                )
            }
        }
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { finish() }
    return {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !PushAlerts.isAllowed(context)) {
            launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            finish()
        }
    }
}

/** Keeps the server up to date while the app is open, and offers alerts once to an account that never chose. */
@Composable
fun PushAlertsHost(uid: String, target: PushTarget, isOnline: Boolean, onMessage: (String) -> Unit) {
    val context = LocalContext.current
    var ask by remember(uid) { mutableStateOf(false) }
    val turnOn = rememberTurnOn(uid, target, onMessage) {}

    LaunchedEffect(uid, target, isOnline) {
        if (!isOnline) return@LaunchedEffect
        if (PushAlerts.isWanted(context, uid)) {
            PushAlerts.sync(context, uid, target)
        } else if (!PushAlerts.wasAsked(context, uid) && (target !is PushTarget.Account || target.recordIds.isNotEmpty())) {
            ask = true
        }
    }

    if (ask) {
        val close = {
            PushAlerts.markAsked(context, uid)
            ask = false
        }
        AlertDialog(
            onDismissRequest = close,
            icon = { Icon(Icons.Filled.Notifications, null) },
            title = { Text(stringResource(R.string.push_ask_title)) },
            text = { Text(stringResource(if (target is PushTarget.Staff) R.string.push_ask_staff else R.string.push_ask_account)) },
            confirmButton = {
                Button(onClick = { close(); turnOn() }, modifier = Modifier.testTag("push_enable_button")) {
                    Text(stringResource(R.string.push_ask_yes))
                }
            },
            dismissButton = { TextButton(onClick = close) { Text(stringResource(R.string.push_ask_later)) } }
        )
    }
}

/** The switch in the account settings. */
@Composable
fun PushAlertsSwitchRow(uid: String, target: PushTarget, onMessage: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val read = { PushAlerts.isWanted(context, uid) && PushAlerts.isAllowed(context) }
    var on by remember(uid) { mutableStateOf(read()) }
    var busy by remember { mutableStateOf(false) }
    val turnOn = rememberTurnOn(uid, target, onMessage) { on = read() }
    // the person may come back from the phone's settings
    LifecycleResumeEffect(uid) {
        on = read()
        onPauseOrDispose { }
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
            Icon(Icons.Filled.Notifications, null, tint = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.width(10.dp))
            Column {
                Text(stringResource(R.string.push_switch_title), fontWeight = FontWeight.Medium)
                Text(
                    stringResource(if (on) R.string.push_switch_on else R.string.push_switch_off),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        Switch(
            checked = on,
            enabled = !busy,
            onCheckedChange = { wanted ->
                if (wanted) {
                    turnOn()
                } else {
                    on = false
                    busy = true
                    scope.launch {
                        PushAlerts.turnOff(context, uid)
                        busy = false
                    }
                }
            },
            modifier = Modifier.testTag("push_switch")
        )
    }
}
