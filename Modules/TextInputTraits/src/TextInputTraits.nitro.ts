import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/TextInputTraits'

/** The software keyboard layout (`UIKeyboardType`). */
export type KeyboardType =
  | 'default'
  | 'ascii-capable'
  | 'numbers-and-punctuation'
  | 'url'
  | 'number-pad'
  | 'phone-pad'
  | 'email-address'
  | 'decimal-pad'
  | 'web-search'

/** The label of the keyboard's return key (`UIReturnKeyType`). */
export type ReturnKeyType =
  | 'default'
  | 'go'
  | 'join'
  | 'next'
  | 'route'
  | 'search'
  | 'send'
  | 'done'
  | 'continue'

/** Automatic capitalization (`UITextAutocapitalizationType`). */
export type AutoCapitalize = 'none' | 'words' | 'sentences' | 'characters'

/** An editing event of a single-line or multiline input. */
export type EditingEvent = 'focus' | 'blur' | 'submit'

/** Text input traits nitro-ui's TextInput doesn't expose yet. */
export interface TextInputTraitOptions {
  secureTextEntry: boolean
  keyboardType: KeyboardType
  returnKeyType: ReturnKeyType
  autoCapitalize: AutoCapitalize
  autoCorrect: boolean
}

/**
 * Configures the UIKit view behind a nitro-ui `TextInput` and reports its
 * focus, blur and return-key presses, which nitro-ui 0.3.0 doesn't.
 *
 * Inputs are addressed by an app-chosen id. Passing nitro-ui's `TextInput`
 * hybrid to this module crashes in nitrogen's cross-module bridge, so `bind`
 * finds the input instead by a placeholder the caller sets to a unique token
 * for the duration of the call.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridTextInputTraits' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTextInputTraits' } })
export declare class TextInputTraits extends HybridObject {
  public constructor()
  /** Binds `id` to the input in any window whose placeholder is `token`. False when none is in a window yet. */
  bind(token: string, id: number): boolean
  /** Forgets `id` and removes its editing listener. */
  unbind(id: number): void
  /** Applies every trait. Secure entry applies to single-line inputs only. */
  apply(id: number, options: TextInputTraitOptions): void
  /** Replaces the input's editing listener. Undefined removes it. `submit` is single-line only. */
  setOnEditingEvent(id: number, listener: ((event: EditingEvent) => void) | undefined): void
}
