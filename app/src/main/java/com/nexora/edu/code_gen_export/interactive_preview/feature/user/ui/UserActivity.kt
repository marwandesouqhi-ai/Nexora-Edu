package com.nexora.edu.code_gen_export.interactive_preview.feature.user.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.nexora.edu.code_gen_export.interactive_preview.feature.user.compose.UserScreen

class UserActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            UserScreen()
        }
    }
}
