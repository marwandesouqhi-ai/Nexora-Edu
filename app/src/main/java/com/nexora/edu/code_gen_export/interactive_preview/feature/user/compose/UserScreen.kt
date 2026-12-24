package com.nexora.edu.code_gen_export.interactive_preview.feature.user.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.sp
import androidx.constraintlayout.compose.*
import com.nexora.edu.R
import com.nexora.edu.code_gen_export.common.utils.AutoSizeText
import com.nexora.edu.code_gen_export.common.utils.rememberScreenScale
import com.nexora.edu.code_gen_export.theme.*

@Composable
fun UserScreen() {
    val scale = rememberScreenScale(designWidth = 393f, designHeight = 759f)
    with(scale) {
        Scaffold { innerPadding ->
            val layoutDirection = LocalLayoutDirection.current
            val rootTopPadding = innerPadding.calculateTopPadding()
            val rootBottomPadding = innerPadding.calculateBottomPadding()
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.color_f_user)
            ) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .fillMaxWidth()
                        .height(rootTopPadding)
                    .background(MaterialTheme.colorScheme.color_f_user)
                )
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(rootBottomPadding)
                    .background(MaterialTheme.colorScheme.color_f_user)
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(
                            start = innerPadding.calculateStartPadding(layoutDirection),
                            top = rootTopPadding,
                            end = innerPadding.calculateEndPadding(layoutDirection),
                            bottom = rootBottomPadding,
                    ),
                    contentAlignment = Alignment.TopCenter
                ) {
                    Box(
                        modifier = Modifier.width(scale.contentWidthDp).fillMaxHeight()
                ) {
                    ConstraintLayout(
                        modifier = Modifier.fillMaxSize()
                ) {
                    val (fMargin2, fMargin, fMargin1) = createRefs()

                    ConstraintLayout(
                        modifier = Modifier.constrainAs(fMargin2) {
                            start.linkTo(parent.start)
                            end.linkTo(parent.end)
                            top.linkTo(parent.top, margin = -5.hdp)
                            width = Dimension.fillToConstraints
                            height = Dimension.value(86.hdp)
                        }.testTag("f_margin2")
                    ) {
                        val (fContainer5) = createRefs()

                        ConstraintLayout(
                            modifier = Modifier.constrainAs(fContainer5) {
                                start.linkTo(parent.start)
                                end.linkTo(parent.end)
                                top.linkTo(parent.top, margin = 40.hdp)
                                width = Dimension.fillToConstraints
                                height = Dimension.value(46.hdp)
                            }.testTag("f_container5")
                        ) {
                            val (fContainer6) = createRefs()

                            ConstraintLayout(
                                modifier = Modifier.constrainAs(fContainer6) {
                                    start.linkTo(parent.start, margin = 20.wdp)
                                    top.linkTo(parent.top)
                                    bottom.linkTo(parent.bottom)
                                    width = Dimension.value(353.wdp)
                                    height = Dimension.fillToConstraints
                                }.testTag("f_container6")
                            ) {
                                val (tvDemo) = createRefs()

                                AutoSizeText(
                                    modifier = Modifier.constrainAs(tvDemo) {
                                        start.linkTo(parent.start)
                                        end.linkTo(parent.end)
                                        top.linkTo(parent.top, margin = 8.hdp)
                                        width = Dimension.value(77.wdp)
                                        height = Dimension.value(37.hdp)
                                    }.testTag("tv_demo"),
                                    contentAlignment = Alignment.Center,
                                    text = stringResource(R.string.demo),
                                    maxFontSize = 29.sp,
                                    color = MaterialTheme.colorScheme.color_text_tv_demo,
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }
                    }

                    ConstraintLayout(
                        modifier = Modifier.constrainAs(fMargin) {
                            start.linkTo(parent.start)
                            end.linkTo(parent.end)
                            top.linkTo(fMargin2.bottom, margin = 152.hdp)
                            width = Dimension.fillToConstraints
                            height = Dimension.value(223.hdp)
                        }.testTag("f_margin")
                    ) {
                        val (fContainer) = createRefs()

                        ConstraintLayout(
                            modifier = Modifier.constrainAs(fContainer) {
                                start.linkTo(parent.start)
                                end.linkTo(parent.end)
                                top.linkTo(parent.top, margin = 40.hdp)
                                width = Dimension.fillToConstraints
                                height = Dimension.value(183.hdp)
                            }.testTag("f_container")
                        ) {
                            val (fHorizontalborder, fHorizontalborder1, fHorizontalborder2) = createRefs()

                            ConstraintLayout(
                                modifier = Modifier.constrainAs(fHorizontalborder) {
                                    start.linkTo(parent.start, margin = 24.wdp)
                                    top.linkTo(parent.top)
                                    width = Dimension.value(345.wdp)
                                    height = Dimension.value(61.hdp)
                                }.testTag("f_horizontalborder")
                            ) {
                                val (fContainer1) = createRefs()

                                ConstraintLayout(
                                    modifier = Modifier.constrainAs(fContainer1) {
                                        start.linkTo(parent.start)
                                        top.linkTo(parent.top, margin = 20.hdp)
                                        width = Dimension.value(112.wdp)
                                        height = Dimension.value(20.hdp)
                                    }.testTag("f_container1")
                                ) {
                                    val (tvOrderTracking) = createRefs()

                                    AutoSizeText(
                                        modifier = Modifier.constrainAs(tvOrderTracking) {
                                            start.linkTo(parent.start)
                                            end.linkTo(parent.end)
                                            top.linkTo(parent.top)
                                            bottom.linkTo(parent.bottom)
                                            width = Dimension.fillToConstraints
                                            height = Dimension.fillToConstraints
                                        }.testTag("tv_order_tracking"),
                                        contentAlignment = Alignment.CenterStart,
                                        text = stringResource(R.string.order_tracking),
                                        maxFontSize = 16.sp,
                                        color = MaterialTheme.colorScheme.color_text_tv_order_tracking,
                                        textAlign = TextAlign.Start
                                    )
                                }
                            }

                            ConstraintLayout(
                                modifier = Modifier.constrainAs(fHorizontalborder1) {
                                    start.linkTo(parent.start, margin = 24.wdp)
                                    top.linkTo(fHorizontalborder.bottom)
                                    width = Dimension.value(345.wdp)
                                    height = Dimension.value(61.hdp)
                                }.testTag("f_horizontalborder1")
                            ) {
                                val (fContainer2) = createRefs()

                                ConstraintLayout(
                                    modifier = Modifier.constrainAs(fContainer2) {
                                        start.linkTo(parent.start)
                                        top.linkTo(parent.top, margin = 20.hdp)
                                        width = Dimension.value(162.wdp)
                                        height = Dimension.value(20.hdp)
                                    }.testTag("f_container2")
                                ) {
                                    val (tvCouponManagement) = createRefs()

                                    AutoSizeText(
                                        modifier = Modifier.constrainAs(tvCouponManagement) {
                                            start.linkTo(parent.start)
                                            end.linkTo(parent.end)
                                            top.linkTo(parent.top)
                                            bottom.linkTo(parent.bottom)
                                            width = Dimension.fillToConstraints
                                            height = Dimension.fillToConstraints
                                        }.testTag("tv_coupon_management"),
                                        contentAlignment = Alignment.CenterStart,
                                        text = stringResource(R.string.coupon_management),
                                        maxFontSize = 16.sp,
                                        color = MaterialTheme.colorScheme.color_text_tv_coupon_management,
                                        textAlign = TextAlign.Start
                                    )
                                }
                            }

                            ConstraintLayout(
                                modifier = Modifier.constrainAs(fHorizontalborder2) {
                                    start.linkTo(parent.start, margin = 24.wdp)
                                    top.linkTo(fHorizontalborder1.bottom)
                                    width = Dimension.value(345.wdp)
                                    height = Dimension.value(61.hdp)
                                }.testTag("f_horizontalborder2")
                            ) {
                                val (fContainer3) = createRefs()

                                ConstraintLayout(
                                    modifier = Modifier.constrainAs(fContainer3) {
                                        start.linkTo(parent.start)
                                        top.linkTo(parent.top, margin = 20.hdp)
                                        width = Dimension.value(131.wdp)
                                        height = Dimension.value(20.hdp)
                                    }.testTag("f_container3")
                                ) {
                                    val (tvProductFootprint) = createRefs()

                                    AutoSizeText(
                                        modifier = Modifier.constrainAs(tvProductFootprint) {
                                            start.linkTo(parent.start)
                                            end.linkTo(parent.end)
                                            top.linkTo(parent.top)
                                            bottom.linkTo(parent.bottom)
                                            width = Dimension.fillToConstraints
                                            height = Dimension.fillToConstraints
                                        }.testTag("tv_product_footprint"),
                                        contentAlignment = Alignment.CenterStart,
                                        text = stringResource(R.string.product_footprint),
                                        maxFontSize = 16.sp,
                                        color = MaterialTheme.colorScheme.color_text_tv_product_footprint,
                                        textAlign = TextAlign.Start
                                    )
                                }
                            }
                        }
                    }

                    ConstraintLayout(
                        modifier = Modifier.constrainAs(fMargin1) {
                            start.linkTo(parent.start)
                            end.linkTo(parent.end)
                            top.linkTo(fMargin.bottom)
                            width = Dimension.fillToConstraints
                            height = Dimension.value(253.hdp)
                        }.testTag("f_margin1")
                    ) {
                        val (fContainer4) = createRefs()

                        ConstraintLayout(
                            modifier = Modifier.constrainAs(fContainer4) {
                                start.linkTo(parent.start)
                                end.linkTo(parent.end)
                                top.linkTo(parent.top, margin = 181.hdp)
                                width = Dimension.fillToConstraints
                                height = Dimension.value(72.hdp)
                            }.testTag("f_container4")
                        ) {
                            val (fLogoutButton) = createRefs()

                            ConstraintLayout(
                                modifier = Modifier.constrainAs(fLogoutButton) {
                                    start.linkTo(parent.start, margin = 24.wdp)
                                    top.linkTo(parent.top)
                                    width = Dimension.value(345.wdp)
                                    height = Dimension.value(52.hdp)
                                }.testTag("f_logout_button").bg_f_logout_button()
                            ) {
                                val (tvLogout) = createRefs()

                                AutoSizeText(
                                    modifier = Modifier.constrainAs(tvLogout) {
                                        start.linkTo(parent.start)
                                        end.linkTo(parent.end)
                                        top.linkTo(parent.top, margin = 16.hdp)
                                        width = Dimension.value(55.wdp)
                                        height = Dimension.value(19.hdp)
                                    }.testTag("tv_logout"),
                                    contentAlignment = Alignment.Center,
                                    text = stringResource(R.string.logout),
                                    maxFontSize = 16.sp,
                                    color = MaterialTheme.colorScheme.color_text_tv_logout,
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }
                    }
                }
                }
                }
            }
        }
    }

}

@Preview(name = "Phone", showBackground = true, showSystemUi = true)
@Composable
fun UserScreenPreview() {
    UserScreen()
}
