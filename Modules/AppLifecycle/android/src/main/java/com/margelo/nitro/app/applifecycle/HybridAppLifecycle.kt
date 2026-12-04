package com.margelo.nitro.app.applifecycle

// Android modules hook the activity with nitroUI.android.activityInitializer instead.
class HybridAppLifecycle : HybridAppLifecycleSpec() {
  override val appDelegateSubscribers: Array<String> = emptyArray()
  override val sceneDelegateSubscribers: Array<String> = emptyArray()

  companion object : HybridAppLifecycleSpec.Companion {
    override fun constructor() = HybridAppLifecycle()
  }
}
