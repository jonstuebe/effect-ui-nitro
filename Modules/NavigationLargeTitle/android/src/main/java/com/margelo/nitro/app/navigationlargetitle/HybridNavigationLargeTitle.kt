package com.margelo.nitro.app.navigationlargetitle

import com.margelo.nitro.renderer.HybridViewControllerSpec

class HybridNavigationLargeTitle : HybridNavigationLargeTitleSpec() {
  // Android's toolbar has no large title.
  override fun setLargeTitle(controller: HybridViewControllerSpec, enabled: Boolean) {}

  companion object : HybridNavigationLargeTitleSpec.Companion {
    override fun constructor() = HybridNavigationLargeTitle()
  }
}
