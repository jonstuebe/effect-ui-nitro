// The file system as Commands: each tap issues one, and its result comes back
// as a message shown below the buttons. Everything happens in a folder in the
// document directory; "Delete the folder" starts over. The native side is
// Modules/FileSystem.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import {
  CopyFile,
  DeleteFile,
  DownloadFile,
  type FileSystemError,
  GetInfo,
  ListDirectory,
  MakeDirectory,
  MoveFile,
  Paths,
  ReadFile,
  WriteFile
} from "../effect-ui-nitro/FileSystem"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

// The paths are constants, but reading them calls native, so not at import time.
const folder = () => Paths.join(Paths.document, "effect-ui-demo")
const note = () => Paths.join(folder(), "note.txt")
const noteCopy = () => Paths.join(folder(), "note-copy.txt")
const moved = () => Paths.join(folder(), "moved.txt")
const downloaded = () => Paths.join(Paths.cache, "downloaded.txt")

const FileSystemDemoMessage = UiSchema.TaggedEnum({
  ClickedMakeFolder: {},
  ClickedWriteNote: {},
  ClickedAppendLine: {},
  ClickedReadNote: {},
  ClickedReadBase64: {},
  ClickedGetInfo: {},
  ClickedCopyNote: {},
  ClickedMoveCopy: {},
  ClickedListFolder: {},
  ClickedDownload: {},
  ClickedDeleteFolder: {},
  ClickedReadMissing: {},
  ClickedMakeFolderAgain: {},
  ClickedWriteOutsideSandbox: {},
  ClickedDownloadMissing: {},
  ClickedDownloadUnknownHost: {},
  SucceededMakeDirectory: { uri: Schema.String },
  SucceededWriteFile: { uri: Schema.String, append: Schema.Boolean },
  SucceededReadFile: { contents: Schema.String },
  SucceededGetInfo: {
    exists: Schema.Boolean,
    isDirectory: Schema.Boolean,
    size: Schema.optional(Schema.Number),
    modificationTime: Schema.optional(Schema.Number)
  },
  SucceededCopyFile: { uri: Schema.String },
  SucceededMoveFile: { uri: Schema.String },
  SucceededListDirectory: { names: Schema.Array(Schema.String) },
  SucceededDownloadFile: { size: Schema.Number, status: Schema.Number, mimeType: Schema.optional(Schema.String) },
  SucceededDeleteFile: { uri: Schema.String },
  // Every Command fails the same way; `command` says which one.
  FailedFileCommand: { command: Schema.String, tag: Schema.String, message: Schema.String }
})
type FileSystemDemoMessage = typeof FileSystemDemoMessage.Type

const Outcome = Schema.Struct({ ok: Schema.Boolean, text: Schema.String })
type Outcome = typeof Outcome.Type

const failed = (command: string) => (error: FileSystemError) =>
  FileSystemDemoMessage.FailedFileCommand({ command, tag: error._tag, message: error.message })

const writeNote = (contents: string, append: boolean) =>
  WriteFile.make({ uri: note(), contents, append }).pipe(Command.match({
    onSuccess: (uri) => FileSystemDemoMessage.SucceededWriteFile({ uri, append }),
    onFailure: failed("WriteFile")
  }))

const readNote = (uri: string, encoding: "utf8" | "base64") =>
  ReadFile.make({ uri, encoding }).pipe(Command.match({
    onSuccess: (contents) => FileSystemDemoMessage.SucceededReadFile({ contents }),
    onFailure: failed("ReadFile")
  }))

const makeFolder = (intermediates: boolean) =>
  MakeDirectory.make({ uri: folder(), intermediates }).pipe(Command.match({
    onSuccess: (uri) => FileSystemDemoMessage.SucceededMakeDirectory({ uri }),
    onFailure: failed("MakeDirectory")
  }))

const download = (url: string) =>
  DownloadFile.make({ url, to: downloaded(), overwrite: true }).pipe(Command.match({
    onSuccess: ({ size, status, mimeType }) => FileSystemDemoMessage.SucceededDownloadFile({ size, status, mimeType }),
    onFailure: failed("DownloadFile")
  }))

// Paths are long; show them from the app's own directories.
const short = (uri: string): string => {
  try {
    return uri.replace(Paths.document, "documents/").replace(Paths.cache, "cache/")
  } catch {
    return uri
  }
}

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 16, color: Color.system.blue }).children(label))

const Heading = <Msg>(h: NitroUi.H<Msg>, label: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(label)

export const FileSystemDemo = NitroUi.component({
  name: "FileSystemDemo",
  model: Schema.Struct({ notes: Schema.Number, outcome: Outcome }),
  message: FileSystemDemoMessage
}).make({
  init: () => ({ notes: 0, outcome: { ok: true, text: "Nothing done yet." } }),
  update: {
    ClickedMakeFolder: ($) => $.run(makeFolder(true)),
    ClickedWriteNote: ($) =>
      $.evolve({ notes: (n) => n + 1 }).run(writeNote(`Note ${$.model.notes + 1} from Effect UI.\n`, false)),
    ClickedAppendLine: ($) => $.run(writeNote("Another line.\n", true)),
    ClickedReadNote: ($) => $.run(readNote(note(), "utf8")),
    ClickedReadBase64: ($) => $.run(readNote(note(), "base64")),
    ClickedGetInfo: ($) =>
      $.run(GetInfo.make({ uri: note() }).pipe(Command.match({
        onSuccess: ({ exists, isDirectory, size, modificationTime }) =>
          FileSystemDemoMessage.SucceededGetInfo({ exists, isDirectory, size, modificationTime }),
        onFailure: failed("GetInfo")
      }))),
    ClickedCopyNote: ($) =>
      $.run(CopyFile.make({ from: note(), to: noteCopy(), overwrite: true }).pipe(Command.match({
        onSuccess: (uri) => FileSystemDemoMessage.SucceededCopyFile({ uri }),
        onFailure: failed("CopyFile")
      }))),
    ClickedMoveCopy: ($) =>
      $.run(MoveFile.make({ from: noteCopy(), to: moved(), overwrite: true }).pipe(Command.match({
        onSuccess: (uri) => FileSystemDemoMessage.SucceededMoveFile({ uri }),
        onFailure: failed("MoveFile")
      }))),
    ClickedListFolder: ($) =>
      $.run(ListDirectory.make({ uri: folder() }).pipe(Command.match({
        onSuccess: (names) => FileSystemDemoMessage.SucceededListDirectory({ names }),
        onFailure: failed("ListDirectory")
      }))),
    ClickedDownload: ($) => $.run(download("https://raw.githubusercontent.com/github/gitignore/main/Node.gitignore")),
    ClickedDeleteFolder: ($) =>
      $.run(DeleteFile.make({ uri: folder() }).pipe(Command.match({
        onSuccess: (uri) => FileSystemDemoMessage.SucceededDeleteFile({ uri }),
        onFailure: failed("DeleteFile")
      }))),
    // The typed failures.
    ClickedReadMissing: ($) => $.run(readNote(Paths.join(folder(), "missing.txt"), "utf8")),
    ClickedMakeFolderAgain: ($) => $.run(makeFolder(false)),
    // The root of the file system is read-only to apps on both platforms.
    ClickedWriteOutsideSandbox: ($) =>
      $.run(WriteFile.make({ uri: "file:///effect-ui-nitro.txt", contents: "Not allowed." }).pipe(Command.match({
        onSuccess: (uri) => FileSystemDemoMessage.SucceededWriteFile({ uri, append: false }),
        onFailure: failed("WriteFile")
      }))),
    ClickedDownloadMissing: ($) => $.run(download("https://raw.githubusercontent.com/github/gitignore/main/no-such-file")),
    ClickedDownloadUnknownHost: ($) => $.run(download("https://no-such-host.invalid/file.txt")),
    SucceededMakeDirectory: ($, { uri }) => $.evolve({ outcome: { ok: true, text: `Made ${short(uri)}` } }),
    SucceededWriteFile: ($, { uri, append }) =>
      $.evolve({ outcome: { ok: true, text: `${append ? "Appended to" : "Wrote"} ${short(uri)}` } }),
    SucceededReadFile: ($, { contents }) => $.evolve({ outcome: { ok: true, text: `Read:\n${contents}` } }),
    SucceededGetInfo: ($, { exists, isDirectory, size, modificationTime }) =>
      $.evolve({
        outcome: {
          ok: true,
          text: !exists
            ? "note.txt doesn't exist."
            : `note.txt: ${isDirectory ? "a directory" : "a file"}, ${size ?? "?"} bytes, modified ${
              modificationTime === undefined ? "?" : new Date(modificationTime).toISOString()
            }`
        }
      }),
    SucceededCopyFile: ($, { uri }) => $.evolve({ outcome: { ok: true, text: `Copied to ${short(uri)}` } }),
    SucceededMoveFile: ($, { uri }) => $.evolve({ outcome: { ok: true, text: `Moved to ${short(uri)}` } }),
    SucceededListDirectory: ($, { names }) =>
      $.evolve({
        outcome: { ok: true, text: names.length === 0 ? "The folder is empty." : `In the folder: ${names.join(", ")}` }
      }),
    SucceededDownloadFile: ($, { size, status, mimeType }) =>
      $.evolve({
        outcome: { ok: true, text: `Downloaded ${size} bytes (${status}, ${mimeType ?? "no type"}) to cache/downloaded.txt` }
      }),
    SucceededDeleteFile: ($, { uri }) => $.evolve({ outcome: { ok: true, text: `Deleted ${short(uri)}` } }),
    FailedFileCommand: ($, { command, tag, message }) =>
      $.evolve({ outcome: { ok: false, text: `${command} failed with ${tag}: ${message}` } })
  },
  view: (h, { outcome }) => {
    const press = (message: FileSystemDemoMessage) => Button(h, labels[message._tag], message)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "Works in documents/effect-ui-demo/: FileManager on iOS, java.nio.file on Android."
        ),
        h.text
          .layout({ padding: 12 })
          .style({ cornerRadius: 12, background: Color.system.secondaryGroupedBackground })
          .typography({ fontSize: 15, color: outcome.ok ? Color.system.label : Color.system.red })
          .children(outcome.text),
        Heading(h, "FILES"),
        press(FileSystemDemoMessage.ClickedMakeFolder()),
        press(FileSystemDemoMessage.ClickedWriteNote()),
        press(FileSystemDemoMessage.ClickedAppendLine()),
        press(FileSystemDemoMessage.ClickedReadNote()),
        press(FileSystemDemoMessage.ClickedReadBase64()),
        press(FileSystemDemoMessage.ClickedGetInfo()),
        press(FileSystemDemoMessage.ClickedCopyNote()),
        press(FileSystemDemoMessage.ClickedMoveCopy()),
        press(FileSystemDemoMessage.ClickedListFolder()),
        press(FileSystemDemoMessage.ClickedDownload()),
        press(FileSystemDemoMessage.ClickedDeleteFolder()),
        Heading(h, "TYPED FAILURES"),
        press(FileSystemDemoMessage.ClickedReadMissing()),
        press(FileSystemDemoMessage.ClickedMakeFolderAgain()),
        press(FileSystemDemoMessage.ClickedWriteOutsideSandbox()),
        press(FileSystemDemoMessage.ClickedDownloadMissing()),
        press(FileSystemDemoMessage.ClickedDownloadUnknownHost())
      )
    )
  }
})

type Clicked = Extract<FileSystemDemoMessage["_tag"], `Clicked${string}`>

const labels: Record<string, string> & { readonly [K in Clicked]: string } = {
  ClickedMakeFolder: "Make the folder",
  ClickedWriteNote: "Write note.txt",
  ClickedAppendLine: "Append a line",
  ClickedReadNote: "Read note.txt",
  ClickedReadBase64: "Read note.txt as base64",
  ClickedGetInfo: "Get note.txt's info",
  ClickedCopyNote: "Copy to note-copy.txt",
  ClickedMoveCopy: "Move note-copy.txt to moved.txt",
  ClickedListFolder: "List the folder",
  ClickedDownload: "Download a file",
  ClickedDeleteFolder: "Delete the folder",
  ClickedReadMissing: "Read a missing file",
  ClickedMakeFolderAgain: "Make the folder again, strictly",
  ClickedWriteOutsideSandbox: "Write outside the sandbox",
  ClickedDownloadMissing: "Download a missing file (404)",
  ClickedDownloadUnknownHost: "Download from an unknown host"
}
