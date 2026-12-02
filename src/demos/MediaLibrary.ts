// The photo library as Commands: each tap issues one, and its result comes
// back as a message shown under the buttons. A simulator or emulator may
// start with an empty library, so the demo writes a bundled sample photo or
// video to the cache directory and saves that. The native side is
// Modules/MediaLibrary.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import { type FileSystemError, Paths, WriteFile } from "../effect-ui-nitro/FileSystem"
import {
  AddAssetsToAlbum,
  Album,
  Asset,
  AssetInfo,
  CreateAlbum,
  CreateAsset,
  GetAlbums,
  GetAssetInfo,
  GetAssets,
  GetPermissions,
  type MediaLibraryError,
  PagedInfo,
  RequestPermissions,
  SaveToLibrary,
  thumbnail
} from "../effect-ui-nitro/MediaLibrary"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { PermissionResponse } from "../effect-ui-nitro/Permission"
import type { PermissionFailed } from "../effect-ui-nitro/Permissions"
import { OpenSettings } from "../effect-ui-nitro/Permissions"
import { sampleJpegBase64, sampleMp4Base64 } from "./assets/mediaSamples"

const ALBUM_TITLE = "Effect UI"
const PAGE_SIZE = 5

// Reading the cache directory calls native, so not at import time.
const samplePhoto = () => Paths.join(Paths.cache, "effect-ui-sample.jpg")
const sampleVideo = () => Paths.join(Paths.cache, "effect-ui-sample.mp4")
const sampleText = () => Paths.join(Paths.cache, "effect-ui-sample.txt")

const Filter = Schema.Literals(["all", "photo", "video"])
type Filter = typeof Filter.Type

/** What to do with a sample file once it's written. */
const Then = Schema.Literals(["save", "create"])

const MediaLibraryDemoMessage = UiSchema.TaggedEnum({
  ClickedCheck: {},
  ClickedRequest: {},
  ClickedRequestWriteOnly: {},
  ClickedOpenSettings: {},
  ClickedSavePhoto: {},
  ClickedSaveVideo: {},
  ClickedCreatePhoto: {},
  ClickedListAll: {},
  ClickedListPhotos: {},
  ClickedListVideos: {},
  ClickedNextPage: {},
  ClickedInfo: {},
  ClickedListAlbums: {},
  ClickedCreateAlbum: {},
  ClickedAddToAlbum: {},
  ClickedSaveMissing: {},
  ClickedSaveText: {},
  ClickedInfoUnknown: {},
  WroteSample: { uri: Schema.String, then: Then },
  GotPermission: { label: Schema.String, response: PermissionResponse },
  OpenedSettings: {},
  Saved: { uri: Schema.String },
  Created: { asset: Asset },
  GotPage: { page: PagedInfo, filter: Filter, more: Schema.Boolean },
  GotInfo: { info: AssetInfo },
  GotAlbums: { albums: Schema.Array(Album) },
  CreatedAlbum: { album: Album },
  AddedToAlbum: { album: Schema.String },
  Failed: { command: Schema.String, tag: Schema.String, message: Schema.String }
})
type MediaLibraryDemoMessage = typeof MediaLibraryDemoMessage.Type

const Outcome = Schema.Struct({ ok: Schema.Boolean, text: Schema.String })

const failed = (command: string) => (error: MediaLibraryError | FileSystemError | PermissionFailed) =>
  MediaLibraryDemoMessage.Failed({
    command,
    tag: error._tag,
    message: error._tag === "PermissionFailed" ? error.reason : error.message
  })

const writeSample = (uri: string, base64: string, then: typeof Then.Type) =>
  WriteFile.make({ uri, contents: base64, encoding: "base64" }).pipe(Command.match({
    onSuccess: (uri) => MediaLibraryDemoMessage.WroteSample({ uri, then }),
    onFailure: failed("WriteFile")
  }))

const save = (localUri: string) =>
  SaveToLibrary.make({ localUri }).pipe(Command.match({
    onSuccess: (uri) => MediaLibraryDemoMessage.Saved({ uri }),
    onFailure: failed("SaveToLibrary")
  }))

const list = (filter: Filter, after?: string) =>
  GetAssets.make({ first: PAGE_SIZE, after, mediaType: filter === "all" ? undefined : filter }).pipe(Command.match({
    onSuccess: (page) => MediaLibraryDemoMessage.GotPage({ page, filter, more: after !== undefined }),
    onFailure: failed("GetAssets")
  }))

const info = (asset: string) =>
  GetAssetInfo.make({ asset }).pipe(Command.match({
    onSuccess: (info) => MediaLibraryDemoMessage.GotInfo({ info }),
    onFailure: failed("GetAssetInfo")
  }))

const describePermission = ({ status, canAskAgain }: PermissionResponse) =>
  `${status}${canAskAgain ? "" : " (can't ask again: use Settings)"}`

const time = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 19)

const describeAsset = (asset: Asset) =>
  `${asset.filename || "(no name)"}: ${asset.mediaType}, ${asset.width}×${asset.height}` +
  `${asset.mediaType === "video" ? `, ${asset.duration.toFixed(1)}s` : ""}, created ${time(asset.creationTime)}`

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 16, color: Color.system.blue }).children(label))

const Heading = <Msg>(h: NitroUi.H<Msg>, label: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(label)

export const MediaLibraryDemo = NitroUi.component({
  name: "MediaLibraryDemo",
  model: Schema.Struct({
    outcome: Outcome,
    filter: Filter,
    page: Schema.optional(PagedInfo),
    /** The newest asset listed or created: what Info and the album buttons use. */
    latest: Schema.optional(Asset),
    album: Schema.optional(Album)
  }),
  message: MediaLibraryDemoMessage
}).make({
  init: () => ({
    outcome: { ok: true, text: "Nothing done yet. Request access, save a sample, then list." },
    filter: "all" as Filter
  }),
  update: {
    ClickedCheck: ($) =>
      $.run(GetPermissions.make({}).pipe(Command.match({
        onSuccess: (response) => MediaLibraryDemoMessage.GotPermission({ label: "Full access", response }),
        onFailure: failed("GetPermissions")
      }))),
    ClickedRequest: ($) =>
      $.run(RequestPermissions.make({}).pipe(Command.match({
        onSuccess: (response) => MediaLibraryDemoMessage.GotPermission({ label: "Requested full access", response }),
        onFailure: failed("RequestPermissions")
      }))),
    ClickedRequestWriteOnly: ($) =>
      $.run(RequestPermissions.make({ writeOnly: true }).pipe(Command.match({
        onSuccess: (response) => MediaLibraryDemoMessage.GotPermission({ label: "Requested write-only", response }),
        onFailure: failed("RequestPermissions")
      }))),
    ClickedOpenSettings: ($) =>
      $.run(OpenSettings.make().pipe(Command.match({
        onSuccess: () => MediaLibraryDemoMessage.OpenedSettings(),
        onFailure: failed("OpenSettings")
      }))),
    ClickedSavePhoto: ($) => $.run(writeSample(samplePhoto(), sampleJpegBase64, "save")),
    ClickedSaveVideo: ($) => $.run(writeSample(sampleVideo(), sampleMp4Base64, "save")),
    ClickedCreatePhoto: ($) => $.run(writeSample(samplePhoto(), sampleJpegBase64, "create")),
    ClickedListAll: ($) => $.run(list("all")),
    ClickedListPhotos: ($) => $.run(list("photo")),
    ClickedListVideos: ($) => $.run(list("video")),
    ClickedNextPage: ($) =>
      $.model.page?.hasNextPage
        ? $.run(list($.model.filter, $.model.page.endCursor))
        : $.evolve({ outcome: { ok: false, text: "No next page: list first, or this is the last one." } }),
    ClickedInfo: ($) =>
      $.model.latest
        ? $.run(info($.model.latest.id))
        : $.evolve({ outcome: { ok: false, text: "List or create an asset first." } }),
    ClickedListAlbums: ($) =>
      $.run(GetAlbums.make().pipe(Command.match({
        onSuccess: (albums) => MediaLibraryDemoMessage.GotAlbums({ albums }),
        onFailure: failed("GetAlbums")
      }))),
    ClickedCreateAlbum: ($) =>
      $.run(CreateAlbum.make({ title: ALBUM_TITLE, asset: $.model.latest?.id }).pipe(Command.match({
        onSuccess: (album) => MediaLibraryDemoMessage.CreatedAlbum({ album }),
        onFailure: failed("CreateAlbum")
      }))),
    ClickedAddToAlbum: ($) =>
      $.model.latest && $.model.album
        ? $.run(AddAssetsToAlbum.make({ assets: [$.model.latest.id], album: $.model.album.id }).pipe(Command.match({
          onSuccess: (album) => MediaLibraryDemoMessage.AddedToAlbum({ album }),
          onFailure: failed("AddAssetsToAlbum")
        })))
        : $.evolve({ outcome: { ok: false, text: "Create the album and list or create an asset first." } }),
    // The typed failures.
    ClickedSaveMissing: ($) => $.run(save(Paths.join(Paths.cache, "no-such-photo.jpg"))),
    ClickedSaveText: ($) => $.run(writeSample(sampleText(), "Tm90IGEgcGhvdG8uCg==", "save")),
    ClickedInfoUnknown: ($) => $.run(info("no-such-asset")),
    WroteSample: ($, { uri, then }) =>
      then === "save"
        ? $.run(save(uri))
        : $.run(CreateAsset.make({ localUri: uri }).pipe(Command.match({
          onSuccess: (asset) => MediaLibraryDemoMessage.Created({ asset }),
          onFailure: failed("CreateAsset")
        }))),
    GotPermission: ($, { label, response }) =>
      $.evolve({ outcome: { ok: response.granted, text: `${label}: ${describePermission(response)}` } }),
    OpenedSettings: ($) => $.evolve({ outcome: { ok: true, text: "Opened Settings." } }),
    Saved: ($, { uri }) =>
      $.evolve({ outcome: { ok: true, text: `Saved ${uri.split("/").pop()} to the library. List to see it.` } }),
    Created: ($, { asset }) =>
      $.evolve({ latest: asset, outcome: { ok: true, text: `Created asset ${asset.id}\n${describeAsset(asset)}` } }),
    GotPage: ($, { page, filter, more }) =>
      $.evolve({
        page,
        filter,
        latest: (latest) => (more ? latest : page.assets[0] ?? latest),
        outcome: {
          ok: true,
          text: `${filter === "all" ? "Assets" : filter === "photo" ? "Photos" : "Videos"}: ${page.assets.length} shown of ${page.totalCount}` +
            `${page.hasNextPage ? `, more after cursor ${page.endCursor}` : ", no more"}` +
            page.assets.map((asset) => `\n• ${describeAsset(asset)}`).join("")
        }
      }),
    GotInfo: ($, { info }) =>
      $.evolve({
        outcome: { ok: true, text: `Info for ${info.id}\nuri: ${info.uri}\nlocalUri: ${info.localUri ?? "none"}` }
      }),
    GotAlbums: ($, { albums }) =>
      $.evolve({
        album: (album) => albums.find((a) => a.title === ALBUM_TITLE) ?? album,
        outcome: {
          ok: true,
          text: albums.length === 0
            ? "No albums."
            : `${albums.length} albums:` + albums.map((a) => `\n• ${a.title || "(untitled)"}: ${a.assetCount}`).join("")
        }
      }),
    CreatedAlbum: ($, { album }) =>
      $.evolve({ album, outcome: { ok: true, text: `Created album "${album.title}" with ${album.assetCount} assets.` } }),
    AddedToAlbum: ($) =>
      $.evolve({ outcome: { ok: true, text: `Added the newest asset to "${ALBUM_TITLE}". List albums to see the count.` } }),
    Failed: ($, { command, tag, message }) =>
      $.evolve({ outcome: { ok: false, text: `${command} failed with ${tag}: ${message}` } })
  },
  view: (h, { outcome, page }) => {
    const press = (message: MediaLibraryDemoMessage) => Button(h, labels[message._tag], message)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "The Photos framework on iOS, MediaStore on Android. Samples are bundled, so an empty simulator works."
        ),
        h.text
          .layout({ padding: 12 })
          .style({ cornerRadius: 12, background: Color.system.secondaryGroupedBackground })
          .typography({ fontSize: 15, color: outcome.ok ? Color.system.label : Color.system.red })
          .children(outcome.text),
        // The listed page's thumbnails, from `thumbnail`.
        h.view.layout({ flexDirection: "row", flexWrap: "wrap", gap: 8 }).children(
          (page?.assets ?? []).map((asset) =>
            h.image
              .key(asset.id)
              .source(thumbnail(asset, { width: 200, height: 200 }))
              .layout({ width: 64, height: 64, overflow: "hidden" })
              .style({ cornerRadius: 8, background: Color.system.secondaryBackground })
          )
        ),
        Heading(h, "PERMISSION"),
        press(MediaLibraryDemoMessage.ClickedCheck()),
        press(MediaLibraryDemoMessage.ClickedRequest()),
        press(MediaLibraryDemoMessage.ClickedRequestWriteOnly()),
        press(MediaLibraryDemoMessage.ClickedOpenSettings()),
        Heading(h, "SAVE"),
        press(MediaLibraryDemoMessage.ClickedSavePhoto()),
        press(MediaLibraryDemoMessage.ClickedSaveVideo()),
        press(MediaLibraryDemoMessage.ClickedCreatePhoto()),
        Heading(h, "LIST"),
        press(MediaLibraryDemoMessage.ClickedListAll()),
        press(MediaLibraryDemoMessage.ClickedListPhotos()),
        press(MediaLibraryDemoMessage.ClickedListVideos()),
        press(MediaLibraryDemoMessage.ClickedNextPage()),
        press(MediaLibraryDemoMessage.ClickedInfo()),
        Heading(h, "ALBUMS"),
        press(MediaLibraryDemoMessage.ClickedListAlbums()),
        press(MediaLibraryDemoMessage.ClickedCreateAlbum()),
        press(MediaLibraryDemoMessage.ClickedAddToAlbum()),
        Heading(h, "TYPED FAILURES"),
        press(MediaLibraryDemoMessage.ClickedSaveMissing()),
        press(MediaLibraryDemoMessage.ClickedSaveText()),
        press(MediaLibraryDemoMessage.ClickedInfoUnknown())
      )
    )
  }
})

type Clicked = Extract<MediaLibraryDemoMessage["_tag"], `Clicked${string}`>

const labels: Record<string, string> & { readonly [K in Clicked]: string } = {
  ClickedCheck: "Check full access",
  ClickedRequest: "Request full access",
  ClickedRequestWriteOnly: "Request write-only access",
  ClickedOpenSettings: "Open app Settings",
  ClickedSavePhoto: "Save the sample photo",
  ClickedSaveVideo: "Save the sample video",
  ClickedCreatePhoto: "Create an asset from the sample photo",
  ClickedListAll: `List the newest ${PAGE_SIZE}`,
  ClickedListPhotos: "List photos only",
  ClickedListVideos: "List videos only",
  ClickedNextPage: "Next page",
  ClickedInfo: "Info for the newest asset",
  ClickedListAlbums: "List albums",
  ClickedCreateAlbum: `Create album "${ALBUM_TITLE}" with the newest`,
  ClickedAddToAlbum: `Add the newest to "${ALBUM_TITLE}"`,
  ClickedSaveMissing: "Save a missing file",
  ClickedSaveText: "Save a text file",
  ClickedInfoUnknown: "Info for an unknown asset"
}
