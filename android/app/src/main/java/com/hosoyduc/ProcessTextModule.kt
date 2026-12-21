package com.hosoyduc

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Cầu nối cho màn hình PROCESS_TEXT: trả về văn bản được chọn do ProcessTextActivity lưu lại.
 */
class ProcessTextModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "HoSoYDucProcessText"

  /** Lấy văn bản người dùng đã bôi đen (rồi xoá khỏi biến tạm). */
  @ReactMethod
  fun getSelectedText(promise: Promise) {
    val t = ProcessTextActivity.currentSelectedText
    ProcessTextActivity.currentSelectedText = ""
    promise.resolve(t)
  }

  /** Đóng Activity PROCESS_TEXT sau khi lưu/huỷ. */
  @ReactMethod
  fun finishActivity() {
    currentActivity?.finish()
  }
}
