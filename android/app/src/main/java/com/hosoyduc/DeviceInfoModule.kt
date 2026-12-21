package com.hosoyduc

import android.os.Build
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableNativeMap

/**
 * Cung cấp thông tin thiết bị giống android.os.Build trong bản Kotlin gốc
 * (Build.MANUFACTURER, Build.MODEL, Build.VERSION.RELEASE) cho lớp deviceInfo.ts.
 */
class DeviceInfoModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "DeviceInfo"

  /** Trả về { manufacturer, model, release } — tương đương Build.*. */
  @ReactMethod
  fun getDeviceInfo(promise: Promise) {
    try {
      val map = WritableNativeMap()
      map.putString("manufacturer", Build.MANUFACTURER ?: "")
      map.putString("model", Build.MODEL ?: "")
      map.putString("release", Build.VERSION.RELEASE ?: "")
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("device_info_error", e)
    }
  }
}
