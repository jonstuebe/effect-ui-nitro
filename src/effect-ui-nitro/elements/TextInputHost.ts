// How the NitroHost builds and updates a `textInput`, after nitro-ui's
// TextInput and TextInputHost React components.
import { TextInputTraits, type TextInputTraitOptions } from "app-textinputtraits"
import { Application, type TextInputChange, viewPropsSetters } from "nitro-ui-renderer"
import type { TextInput } from "nitro-ui-renderer/hybrids"
import type { NitroNode } from "../NitroHost"
import type { Layout } from "../NitroUi"
import type { ChangePayload } from "./TextInput"

export { tag } from "./TextInput"

let traits: TextInputTraits | undefined
const getTraits = () => (traits ??= new TextInputTraits())

const traitProps = new Set(["secureTextEntry", "keyboardType", "returnKeyType", "autoCapitalize", "autoCorrect"])

// The traits module addresses inputs by id. It can't take nitro-ui's
// TextInput hybrid (nitrogen's cross-module bridge passes it as garbage), so
// the id is bound once the input is in a window, by a placeholder token.
interface Binding {
  readonly id: number
  bound: boolean
}
const bindings = new WeakMap<NitroNode, Binding>()
let nextId = 1

const traitOptions = (node: NitroNode): TextInputTraitOptions => {
  const p = node.props
  return {
    secureTextEntry: p.secureTextEntry === true,
    keyboardType: (p.keyboardType as TextInputTraitOptions["keyboardType"] | undefined) ?? "default",
    returnKeyType: (p.returnKeyType as TextInputTraitOptions["returnKeyType"] | undefined) ?? "default",
    autoCapitalize: (p.autoCapitalize as TextInputTraitOptions["autoCapitalize"] | undefined) ?? "sentences",
    autoCorrect: p.autoCorrect !== false
  }
}

const tryBind = (node: NitroNode, input: TextInput, binding: Binding, attempts: number): void => {
  if (binding.bound) return
  const token = `\u2063effect-ui-nitro-textInput-${binding.id}`
  input.placeholder = token
  const found = getTraits().bind(token, binding.id)
  input.placeholder = node.props.placeholder as string | undefined
  if (!found) {
    // Not in a window yet, as during the first mount.
    if (attempts > 0) setTimeout(() => tryBind(node, input, binding, attempts - 1), 16)
    return
  }
  binding.bound = true
  getTraits().apply(binding.id, traitOptions(node))
  getTraits().setOnEditingEvent(binding.id, (event) => {
    send(node, event, event === "submit" ? { text: input.text } : {})
  })
}

const defaultLayout = (node: NitroNode): Layout => ({
  height: node.props.multiline === true ? 120 : 44,
  overflow: "hidden"
})

const payload = (change: TextInputChange): ChangePayload => {
  const out: { text: string; selectedTextRange?: TextInputChange["selectedTextRange"]; markedTextRange?: TextInputChange["markedTextRange"] } = { text: change.text }
  if (change.selectedTextRange !== undefined) out.selectedTextRange = change.selectedTextRange
  if (change.markedTextRange !== undefined) out.markedTextRange = change.markedTextRange
  return out
}

const send = (node: NitroNode, event: string, value: unknown): void => {
  const events = node.events
  const handler = events?.handlers[event]
  if (handler !== undefined) events!.dispatch(event, handler, value)
}

// After an edit's message has run, put the Model's value back if the Model
// didn't take the edit. A patch that took it already set the same text.
const restoreSoon = (node: NitroNode, input: TextInput): void => {
  setTimeout(() => {
    const value = node.props.value
    if (typeof value === "string" && input.markedTextRange === undefined && input.text !== value) {
      input.setText(value)
    }
  }, 0)
}

/** Makes the native input. `multiline` is read once, here. */
export const createView = (props: Readonly<Record<string, unknown>>): TextInput =>
  Application.createTextInput(props.multiline === true)

/** Wires the input's native listeners to the node's current handlers. */
export const attach = (node: NitroNode, requestLayout: () => void): NitroNode => {
  const input = node.view as TextInput
  node.props.multiline = input.multiline
  viewPropsSetters.layout?.(input, defaultLayout(node), undefined)
  input.addOnLayoutInvalidatedListener(requestLayout)
  input.addOnTextChangedListener((change) => {
    send(node, "change", payload(change))
    restoreSoon(node, input)
  })
  input.addOnSelectionChangedListener((change) => send(node, "selectionChange", payload(change)))
  const binding: Binding = { id: nextId++, bound: false }
  bindings.set(node, binding)
  setTimeout(() => tryBind(node, input, binding, 120), 0)
  return node
}

/** Sets a `textInput` prop. Returns false for a prop the shared setters handle. */
export const setProp = (node: NitroNode, name: string, value: unknown, previous: unknown): boolean => {
  const input = node.view as TextInput
  if (name === "layout") {
    const base = defaultLayout(node)
    viewPropsSetters.layout?.(input, { ...base, ...(value as Layout) }, { ...base, ...(previous as Layout) })
    return true
  }
  if (name === "value") {
    input.setText(typeof value === "string" ? value : "")
    return true
  }
  if (name === "placeholder") {
    input.placeholder = value as string | undefined
    return true
  }
  if (name === "multiline") {
    if (value !== input.multiline && !(value === undefined && !input.multiline)) {
      throw new Error("Changing textInput.multiline requires a new key.")
    }
    return true
  }
  if (traitProps.has(name)) {
    // Before the input is bound, binding applies every trait.
    const binding = bindings.get(node)
    if (binding?.bound === true) getTraits().apply(binding.id, traitOptions(node))
    return true
  }
  return false
}
