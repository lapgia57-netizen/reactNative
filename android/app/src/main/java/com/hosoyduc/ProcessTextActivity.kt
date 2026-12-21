package com.hosoyduc

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

/**
 * Activity nhận văn bản được bôi đen (ACTION_PROCESS_TEXT) — giữ nguyên chức năng
 * ProcessTextActivity.kt gốc của app Android.
 *
 * Hiển thị màn hình React Native (component "HoSoYDucProcessText"), văn bản được chọn
 * chuyển sang JS qua native module HoSoYDucProcessText.
 */
class ProcessTextActivity : ReactActivity() {

  /** Component JS hiển thị cho Activity này. */
  override fun getMainComponentName(): String = "HoSoYDucProcessText"

  /** Bật New Architecture (Fabric) giống MainActivity. */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onCreate(savedInstanceState: Bundle?) {
    // Lưu văn bản được chọn TRƯỚC khi React khởi động để JS đọc được ngay khi mount.
    currentSelectedText =
      intent?.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString().orEmpty()
    super.onCreate(savedInstanceState)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    currentSelectedText =
      intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString().orEmpty()
  }

  companion object {
    /** Văn bản đã chọn, đọc bởi ProcessTextModule (xoá sau khi JS lấy). */
    var currentSelectedText: String = ""
  }
}
