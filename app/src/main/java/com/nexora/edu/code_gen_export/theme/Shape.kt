package com.nexora.edu.code_gen_export.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.Composable
import androidx.compose.material3.MaterialTheme

@Composable
fun Modifier.bg_f_logout_button(): Modifier = this.background(color = MaterialTheme.colorScheme.color_f_logout_button, shape = RoundedCornerShape(14.7.dp))
