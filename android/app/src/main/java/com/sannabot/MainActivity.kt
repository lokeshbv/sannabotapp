package com.sannabot

import android.content.Intent
import android.os.SystemClock
import android.view.KeyEvent
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.sannabot.native.WakeWordModule

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "SannaBot"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  /**
   * Required for launchMode="singleTask".
   * Forwards any incoming intents (e.g. deep links) to React Native.
   * Note: OAuth redirects (sannabot://) are handled by AppAuth's
   * RedirectUriReceiverActivity, NOT by MainActivity directly.
   */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
  }

  /**
   * Free, always-available activation when no wake-word SDK key is configured:
   * double-press either volume key while Sanna is in the foreground.
   * Media-button presses (headset/car) are handled by WakeWordModule's receiver.
   */
  private var lastVolumePress = 0L

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
      val now = SystemClock.elapsedRealtime()
      if (now - lastVolumePress < 450L) {
        lastVolumePress = 0L
        WakeWordModule.active?.emitWake("push_to_talk")
        return true
      }
      lastVolumePress = now
    }
    return super.onKeyDown(keyCode, event)
  }
}
