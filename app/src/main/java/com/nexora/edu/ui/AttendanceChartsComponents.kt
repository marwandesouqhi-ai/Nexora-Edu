package com.nexora.edu.ui

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.Student
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningFg
import com.nexora.edu.ui.theme.adaptiveDangerColors
import com.nexora.edu.ui.theme.adaptiveInfoColors
import com.nexora.edu.ui.theme.adaptiveSuccessColors
import com.nexora.edu.ui.theme.adaptiveWarningColors

private data class DailyChartBucket(
    val dateKey: String,
    val dayNumber: String,
    val presentOrLateCount: Int,
    val absentCount: Int,
    val excusedCount: Int,
    val total: Int
)

private data class GroupChartBucket(
    val groupName: String,
    val presentOrLateCount: Int,
    val absentCount: Int,
    val total: Int,
    val attendanceRate: Int
)

@Composable
fun MonthlyAttendanceChartsCard(
    students: List<Student>,
    monthRecords: List<AttendanceRecord>,
    selectedMonthKey: String,
    modifier: Modifier = Modifier
) {
    var chartMode by remember { mutableIntStateOf(0) } // 0 = Daily bars, 1 = Group comparison
    var playAnimation by remember(selectedMonthKey, monthRecords.size) { mutableStateOf(false) }

    LaunchedEffect(selectedMonthKey, monthRecords.size) {
        playAnimation = true
    }

    val animProgress by animateFloatAsState(
        targetValue = if (playAnimation) 1f else 0f,
        animationSpec = tween(durationMillis = 650, easing = FastOutSlowInEasing),
        label = "attendance_chart_progress"
    )

    val presentCount = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.PRESENT } }
    val lateCount = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.LATE } }
    val absentCount = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.ABSENT } }
    val excusedCount = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.EXCUSED } }
    val totalRecords = monthRecords.size
    val overallRate = if (totalRecords > 0) ((presentCount + lateCount) * 100) / totalRecords else 0

    val dailyBuckets = remember(monthRecords) {
        monthRecords
            .groupBy { it.dateKey }
            .entries
            .sortedBy { it.key }
            .takeLast(8)
            .map { (dateKey, recs) ->
                val dayPart = dateKey.substringAfterLast("-", dateKey).trimStart('0').ifEmpty { "0" }
                val presentOrLate = recs.count {
                    it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE
                }
                val absent = recs.count { it.statusEnum == AttendanceStatus.ABSENT }
                val excused = recs.count { it.statusEnum == AttendanceStatus.EXCUSED }
                DailyChartBucket(
                    dateKey = dateKey,
                    dayNumber = dayPart,
                    presentOrLateCount = presentOrLate,
                    absentCount = absent,
                    excusedCount = excused,
                    total = recs.size
                )
            }
    }

    val groupBuckets = remember(students, monthRecords) {
        val studentGroupMap = students.associate { it.id to it.groupName }
        monthRecords
            // the group the entry was recorded in: a student can be in several
            .groupBy { r -> r.groupName.ifBlank { studentGroupMap[r.studentId] ?: "عام" } }
            .entries
            .map { (groupName, recs) ->
                val presentOrLate = recs.count {
                    it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE
                }
                val absent = recs.count { it.statusEnum == AttendanceStatus.ABSENT }
                val rate = if (recs.isNotEmpty()) (presentOrLate * 100) / recs.size else 0
                GroupChartBucket(
                    groupName = groupName,
                    presentOrLateCount = presentOrLate,
                    absentCount = absent,
                    total = recs.size,
                    attendanceRate = rate
                )
            }
            .sortedByDescending { it.attendanceRate }
    }

    Card(
        shape = MaterialTheme.shapes.extraLarge,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier
            .fillMaxWidth()
            .testTag("monthly_attendance_charts_card")
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.padding(16.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = MaterialTheme.colorScheme.primaryContainer,
                        modifier = Modifier.size(36.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Filled.BarChart,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    Column {
                        Text(
                            text = "الرسوم البيانية للحضور والغياب",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = ArabicDateHelper.formatMonthArabic(selectedMonthKey),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                if (totalRecords > 0) {
                    StatusBadge(
                        text = "$totalRecords سجل",
                        backgroundColor = MaterialTheme.colorScheme.secondaryContainer,
                        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                    )
                }
            }

            if (totalRecords == 0) {
                Surface(
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.padding(vertical = 22.dp, horizontal = 16.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.BarChart,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
                            modifier = Modifier.size(32.dp)
                        )
                        Text(
                            text = "لا توجد بيانات حضور مسجلة لهذا الشهر بعد",
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center
                        )
                        Text(
                            text = "ستظهر الرسوم البيانية تلقائياً بمجرد تسجيل حضور أو غياب الطلاب.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center
                        )
                    }
                }
            } else {
                // 1. Donut Distribution Chart + Breakdown Legend
                AttendanceDonutSection(
                    presentCount = presentCount,
                    lateCount = lateCount,
                    absentCount = absentCount,
                    excusedCount = excusedCount,
                    totalRecords = totalRecords,
                    overallRate = overallRate,
                    animProgress = animProgress
                )

                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f))

                // 2. Interactive Comparison Switcher (By Day vs By Group)
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    SegmentedButton(
                        selected = chartMode == 0,
                        onClick = { chartMode = 0 },
                        shape = SegmentedButtonDefaults.itemShape(index = 0, count = 2),
                        icon = {
                            Icon(
                                imageVector = Icons.Filled.CalendarMonth,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                        },
                        modifier = Modifier.testTag("chart_mode_daily")
                    ) {
                        Text("حسب الأيام", style = MaterialTheme.typography.labelLarge)
                    }
                    SegmentedButton(
                        selected = chartMode == 1,
                        onClick = { chartMode = 1 },
                        shape = SegmentedButtonDefaults.itemShape(index = 1, count = 2),
                        icon = {
                            Icon(
                                imageVector = Icons.Filled.Groups,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                        },
                        modifier = Modifier.testTag("chart_mode_groups")
                    ) {
                        Text("حسب المجموعات", style = MaterialTheme.typography.labelLarge)
                    }
                }

                if (chartMode == 0) {
                    DailyAttendanceBarChart(
                        buckets = dailyBuckets,
                        animProgress = animProgress
                    )
                } else {
                    GroupAttendanceComparisonChart(
                        buckets = groupBuckets,
                        animProgress = animProgress
                    )
                }
            }
        }
    }
}

@Composable
private fun AttendanceDonutSection(
    presentCount: Int,
    lateCount: Int,
    absentCount: Int,
    excusedCount: Int,
    totalRecords: Int,
    overallRate: Int,
    animProgress: Float
) {
    val trackColor = MaterialTheme.colorScheme.surfaceContainerHigh
    val (successBg, successFg) = adaptiveSuccessColors()
    val (warnBg, warnFg) = adaptiveWarningColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()
    val (infoBg, infoFg) = adaptiveInfoColors()
    val segments = remember(presentCount, lateCount, absentCount, excusedCount, successFg, warnFg, dangerFg, infoFg) {
        listOf(
            Triple("حاضر", presentCount, successFg),
            Triple("متأخر", lateCount, warnFg),
            Triple("غائب", absentCount, dangerFg),
            Triple("مستأذن", excusedCount, infoFg)
        )
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("attendance_donut_chart")
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(134.dp)
        ) {
            Canvas(modifier = Modifier.size(134.dp)) {
                val strokeWidth = size.minDimension * 0.16f
                val inset = strokeWidth / 2f
                val arcSize = Size(size.width - strokeWidth, size.height - strokeWidth)
                val topLeft = Offset(inset, inset)

                // Background ring track
                drawArc(
                    color = trackColor,
                    startAngle = 0f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = strokeWidth)
                )

                if (totalRecords > 0) {
                    val activeSegments = segments.filter { it.second > 0 }
                    val gapDegrees = if (activeSegments.size > 1) 3.5f else 0f
                    var currentStart = -90f
                    activeSegments.forEach { (_, count, color) ->
                        val rawSweep = (count.toFloat() / totalRecords.toFloat()) * 360f
                        val sweep = ((rawSweep - gapDegrees).coerceAtLeast(1.5f)) * animProgress
                        drawArc(
                            color = color,
                            startAngle = currentStart,
                            sweepAngle = sweep,
                            useCenter = false,
                            topLeft = topLeft,
                            size = arcSize,
                            style = Stroke(width = strokeWidth, cap = StrokeCap.Butt)
                        )
                        currentStart += rawSweep
                    }
                }
            }

            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    text = "$overallRate%",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.ExtraBold,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = "نسبة الحضور",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.weight(1f)
        ) {
            DonutLegendRow("حاضر", presentCount, totalRecords, successFg, successBg)
            DonutLegendRow("متأخر", lateCount, totalRecords, warnFg, warnBg)
            DonutLegendRow("غائب", absentCount, totalRecords, dangerFg, dangerBg)
            DonutLegendRow("مستأذن", excusedCount, totalRecords, infoFg, infoBg)
        }
    }
}

@Composable
private fun DonutLegendRow(
    label: String,
    count: Int,
    total: Int,
    fgColor: Color,
    bgColor: Color
) {
    val pct = if (total > 0) (count * 100) / total else 0
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(fgColor)
            )
            Text(
                text = label,
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.Medium
            )
        }
        Surface(
            color = bgColor,
            shape = RoundedCornerShape(999.dp)
        ) {
            Text(
                text = "$count ($pct%)",
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.Bold,
                color = fgColor,
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
            )
        }
    }
}

@Composable
private fun DailyAttendanceBarChart(
    buckets: List<DailyChartBucket>,
    animProgress: Float
) {
    val gridColor = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f)
    val maxCount = remember(buckets) {
        buckets.maxOfOrNull { maxOf(it.presentOrLateCount, it.absentCount) }?.coerceAtLeast(1) ?: 1
    }

    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("daily_attendance_bar_chart")
    ) {
        Row(
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(
                text = "مقارنة الحضور والغياب في آخر ${buckets.size} أيام مسجلة",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ChartDotLegend("حضور", StatusSuccessFg)
                ChartDotLegend("غياب", StatusDangerFg)
            }
        }

        // Native Canvas grouped bar chart using DrawScope dynamic size
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(152.dp)
        ) {
            val topPadding = 12.dp.toPx()
            val bottomPadding = 6.dp.toPx()
            val chartHeight = (size.height - topPadding - bottomPadding).coerceAtLeast(1f)
            val baselineY = size.height - bottomPadding

            // Subtle horizontal reference gridlines (0%, 50%, 100%)
            listOf(0f, 0.5f, 1f).forEach { fraction ->
                val y = baselineY - (chartHeight * fraction)
                drawLine(
                    color = gridColor,
                    start = Offset(0f, y),
                    end = Offset(size.width, y),
                    strokeWidth = 1.dp.toPx()
                )
            }

            if (buckets.isNotEmpty()) {
                val slotWidth = size.width / buckets.size
                val barPairWidth = (slotWidth * 0.62f).coerceAtMost(38.dp.toPx())
                val singleBarGap = 3.dp.toPx()
                val singleBarWidth = ((barPairWidth - singleBarGap) / 2f).coerceAtLeast(4.dp.toPx())
                val corner = CornerRadius(4.dp.toPx(), 4.dp.toPx())

                buckets.forEachIndexed { idx, bucket ->
                    val slotCenterX = slotWidth * idx + (slotWidth / 2f)
                    val pairLeftX = slotCenterX - (barPairWidth / 2f)

                    // Present + Late bar
                    val presentHeight = (bucket.presentOrLateCount.toFloat() / maxCount.toFloat()) *
                        chartHeight * animProgress
                    if (presentHeight > 0.5f) {
                        drawRoundRect(
                            color = StatusSuccessFg,
                            topLeft = Offset(pairLeftX, baselineY - presentHeight),
                            size = Size(singleBarWidth, presentHeight),
                            cornerRadius = corner
                        )
                    }

                    // Absent bar
                    val absentHeight = (bucket.absentCount.toFloat() / maxCount.toFloat()) *
                        chartHeight * animProgress
                    if (absentHeight > 0.5f) {
                        drawRoundRect(
                            color = StatusDangerFg,
                            topLeft = Offset(pairLeftX + singleBarWidth + singleBarGap, baselineY - absentHeight),
                            size = Size(singleBarWidth, absentHeight),
                            cornerRadius = corner
                        )
                    }
                }
            }
        }

        // Synchronized X-axis day & numeric counts row
        Row(
            horizontalArrangement = Arrangement.SpaceEvenly,
            modifier = Modifier.fillMaxWidth()
        ) {
            buckets.forEach { bucket ->
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.weight(1f)
                ) {
                    Text(
                        text = "${bucket.presentOrLateCount}/${bucket.absentCount}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1
                    )
                    Text(
                        text = "يوم ${bucket.dayNumber}",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Clip
                    )
                }
            }
        }
    }
}

@Composable
private fun GroupAttendanceComparisonChart(
    buckets: List<GroupChartBucket>,
    animProgress: Float
) {
    val trackColor = MaterialTheme.colorScheme.surfaceContainerHigh

    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("group_attendance_comparison_chart")
    ) {
        Text(
            text = "نسبة الالتزام بالحضور لكل مجموعة",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        buckets.forEach { bucket ->
            val barColor = when {
                bucket.attendanceRate >= 80 -> StatusSuccessFg
                bucket.attendanceRate >= 60 -> StatusWarningFg
                else -> StatusDangerFg
            }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = bucket.groupName,
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "حضور ${bucket.presentOrLateCount} • غياب ${bucket.absentCount} (${bucket.attendanceRate}%)",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = barColor
                    )
                }

                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(10.dp)
                ) {
                    val radius = CornerRadius(size.height / 2f, size.height / 2f)
                    drawRoundRect(
                        color = trackColor,
                        topLeft = Offset.Zero,
                        size = size,
                        cornerRadius = radius
                    )
                    val filledWidth = (size.width * (bucket.attendanceRate / 100f) * animProgress)
                        .coerceIn(0f, size.width)
                    if (filledWidth > 0f) {
                        drawRoundRect(
                            color = barColor,
                            topLeft = Offset.Zero,
                            size = Size(filledWidth, size.height),
                            cornerRadius = radius
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ChartDotLegend(label: String, color: Color) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(color)
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Medium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}
