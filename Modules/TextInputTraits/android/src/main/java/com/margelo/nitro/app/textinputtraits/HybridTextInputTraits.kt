package com.margelo.nitro.app.textinputtraits

import com.margelo.nitro.core.Callback

// Not implemented on Android yet: `bind` finds no input, so traits and
// editing events are skipped there. Only iOS has been built and run.
class HybridTextInputTraits : HybridTextInputTraitsSpec() {
  override fun bind(token: String, id: Double): Boolean = false

  override fun unbind(id: Double) {}

  override fun apply(id: Double, options: TextInputTraitOptions) {}

  override fun setOnEditingEvent(id: Double, listener: Callback<(event: EditingEvent) -> Unit>?) {}

  companion object : HybridTextInputTraitsSpec.Companion {
    override fun constructor() = HybridTextInputTraits()
  }
}
