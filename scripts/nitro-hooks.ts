// Wires app modules into the iOS app without hand edits, after `nitro-ui prepare`:
// - generates the app and scene delegate subscriber list that AppLifecycle's
//   forwarding delegates call, from each module's `nitroUI.ios` in package.json;
// - merges each module's `nitroUI.ios.infoPlist` into the app's Info.plist,
//   adding what's missing and never changing a value that's there.
//
//   bun scripts/nitro-hooks.ts           write both, print what changed
//   bun scripts/nitro-hooks.ts --check   change nothing; exit 1 if either is out of date
//
// A prototype of what `nitro-ui prepare` would do upstream; see the README's
// "Module lifecycle hooks".
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'

type Json = string | number | boolean | Json[] | { [key: string]: Json }

interface IOSHooks {
  swiftModule: string
  appDelegateSubscribers: string[]
  sceneDelegateSubscribers: string[]
  infoPlist: Record<string, Json>
}

interface HookedModule extends IOSHooks {
  packageName: string
  directory: string
}

const root = resolve(dirname(new URL(import.meta.url).pathname), '..')
const check = process.argv.includes('--check')
const appTarget = join(root, 'ios/NitroUI')
const generatedPath = join(appTarget, 'NitroUILifecycleSubscribers.generated.swift')
const infoPlistPath = join(appTarget, 'Info.plist')
const providerClass = 'NitroUILifecycleSubscriberProvider'
const lifecycleModule = 'NitroLifecycleHooks'
const swiftIdentifier = /^[A-Za-z_][A-Za-z0-9_]*$/

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, 'utf8'))
}

// The same packages `nitro-ui prepare` links: the app's dependencies that have a
// nitro.json, and the directories app.json's `modules` patterns match.
function moduleDirectories(): string[] {
  const manifestPath = join(root, 'package.json')
  const manifest = readJson(manifestPath)
  const require = createRequire(manifestPath)
  const directories = new Set<string>()
  const names = Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies })
  for (const name of names) {
    const searchPaths = require.resolve.paths(`${name}/package.json`) ?? []
    const packagePath = searchPaths.map((path) => join(path, name, 'package.json')).find((path) => existsSync(path))
    if (packagePath === undefined) continue
    const directory = dirname(packagePath)
    if (existsSync(join(directory, 'nitro.json'))) directories.add(realpathSync(directory))
  }
  const appConfig = readJson(join(root, 'app.json'))
  const patterns: string[] = appConfig.modules ?? ['Modules/*']
  for (const pattern of patterns) {
    const glob = new Bun.Glob(join(pattern, 'nitro.json'))
    for (const path of glob.scanSync({ cwd: root, absolute: true })) directories.add(realpathSync(dirname(path)))
  }
  return Array.from(directories)
}

function identifiers(value: unknown, where: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && swiftIdentifier.test(item))) {
    throw new Error(`${where} must be an array of Swift type names.`)
  }
  return value
}

function readHooks(directory: string): HookedModule | undefined {
  const manifest = readJson(join(directory, 'package.json'))
  const ios = manifest.nitroUI?.ios
  if (ios === undefined) return undefined
  const where = `${manifest.name}: nitroUI.ios`
  const nitro = readJson(join(directory, 'nitro.json'))
  const swiftModule: unknown = ios.swiftModule ?? nitro.apple?.moduleName
  if (typeof swiftModule !== 'string' || !swiftIdentifier.test(swiftModule)) throw new Error(`${where}.swiftModule must be a Swift module name.`)
  const infoPlist: unknown = ios.infoPlist ?? {}
  if (typeof infoPlist !== 'object' || infoPlist === null || Array.isArray(infoPlist)) throw new Error(`${where}.infoPlist must be an object.`)
  return {
    packageName: manifest.name,
    directory: directory,
    swiftModule: swiftModule,
    appDelegateSubscribers: identifiers(ios.appDelegateSubscribers, `${where}.appDelegateSubscribers`),
    sceneDelegateSubscribers: identifiers(ios.sceneDelegateSubscribers, `${where}.sceneDelegateSubscribers`),
    infoPlist: infoPlist as Record<string, Json>,
  }
}

function subscriberSource(modules: HookedModule[]): string {
  const seen = new Map<string, string>()
  for (const module of modules) {
    for (const name of [...module.appDelegateSubscribers, ...module.sceneDelegateSubscribers]) {
      const owner = seen.get(name)
      if (owner !== undefined && owner !== module.packageName) throw new Error(`${name} is declared by both ${owner} and ${module.packageName}.`)
      seen.set(name, module.packageName)
    }
  }
  const imports = new Set([lifecycleModule, 'Foundation'])
  for (const module of modules) {
    if (module.appDelegateSubscribers.length + module.sceneDelegateSubscribers.length > 0) imports.add(module.swiftModule)
  }
  const list = (pick: (module: HookedModule) => string[]) => {
    const lines = modules.flatMap((module) => pick(module).map((name) => `      ${name}(), // ${module.packageName}`))
    return lines.length === 0 ? '    []' : ['    [', ...lines, '    ]'].join('\n')
  }
  return `// Generated by scripts/nitro-hooks.ts from each module's nitroUI.ios in package.json.
// Don't edit: \`bun install\` or \`bun run prepare:native\` rewrites it.
${Array.from(imports).sort().map((name) => `import ${name}`).join('\n')}

// NitroLifecycle's delegates find this class by name; see NitroLifecycleSubscribers.
@MainActor
@objc(${providerClass})
final class ${providerClass}: NSObject, NitroLifecycleSubscriberProvider {
  static func appDelegateSubscribers() -> [any NitroAppDelegateSubscriber] {
${list((module) => module.appDelegateSubscribers)}
  }

  static func sceneDelegateSubscribers() -> [any NitroSceneDelegateSubscriber] {
${list((module) => module.sceneDelegateSubscribers)}
  }
}
`
}

function equal(a: Json, b: Json): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function isObject(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface PlistEdit {
  keyPath: string
  value: Json
  append: boolean
  owner: string
}

// Additions only: a missing key, a missing item in an existing array, or a
// missing key in an existing dictionary. A different existing value is kept and reported.
function plistEdits(current: Json | undefined, wanted: Json, keyPath: string, owner: string, edits: PlistEdit[], conflicts: string[]): void {
  if (current === undefined) {
    edits.push({ keyPath: keyPath, value: wanted, append: false, owner: owner })
  } else if (Array.isArray(current) && Array.isArray(wanted)) {
    for (const item of wanted) {
      if (current.some((existing) => equal(existing, item))) continue
      current.push(item)
      edits.push({ keyPath: keyPath, value: item, append: true, owner: owner })
    }
  } else if (isObject(current) && isObject(wanted)) {
    for (const [key, value] of Object.entries(wanted)) {
      if (key.includes('.')) throw new Error(`${owner}: Info.plist key ${keyPath}.${key} contains a dot, which plutil reads as a key path.`)
      plistEdits(current[key], value, `${keyPath}.${key}`, owner, edits, conflicts)
      if (current[key] === undefined) current[key] = value
    }
  } else if (!equal(current, wanted)) {
    conflicts.push(`${keyPath}: kept the app's ${JSON.stringify(current)}; ${owner} declares ${JSON.stringify(wanted)}`)
  }
}

function mergeInfoPlist(modules: HookedModule[]): { edits: PlistEdit[]; conflicts: string[] } {
  const plist: { [key: string]: Json } = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', infoPlistPath], { encoding: 'utf8' }))
  const edits: PlistEdit[] = []
  const conflicts: string[] = []
  for (const module of modules) {
    for (const [key, value] of Object.entries(module.infoPlist)) {
      if (key.includes('.')) throw new Error(`${module.packageName}: Info.plist key ${key} contains a dot, which plutil reads as a key path.`)
      plistEdits(plist[key], value, key, module.packageName, edits, conflicts)
      if (plist[key] === undefined) plist[key] = value
    }
  }
  if (!check) {
    for (const edit of edits) {
      const args = ['-insert', edit.keyPath, '-json', JSON.stringify(edit.value)]
      if (edit.append) args.push('-append')
      execFileSync('plutil', [...args, infoPlistPath])
    }
  }
  return { edits, conflicts }
}

function main(): void {
  if (!existsSync(appTarget)) return
  const modules = moduleDirectories()
    .map(readHooks)
    .filter((module): module is HookedModule => module !== undefined)
    .sort((a, b) => (a.packageName < b.packageName ? -1 : a.packageName > b.packageName ? 1 : 0))
  let stale = false

  const source = subscriberSource(modules)
  const previous = existsSync(generatedPath) ? readFileSync(generatedPath, 'utf8') : undefined
  const generatedName = relative(root, generatedPath)
  if (previous !== source) {
    stale = true
    if (check) console.log(`${generatedName} is out of date.`)
    else {
      writeFileSync(generatedPath, source)
      console.log(`Wrote ${generatedName}.`)
    }
  }

  const { edits, conflicts } = mergeInfoPlist(modules)
  const plistName = relative(root, infoPlistPath)
  for (const edit of edits) {
    const action = edit.append ? `append ${JSON.stringify(edit.value)} to` : `add`
    console.log(`${check ? 'Missing' : 'Changed'} in ${plistName}: ${action} ${edit.keyPath} (${edit.owner}).`)
  }
  for (const conflict of conflicts) console.log(`Note: ${plistName} ${conflict}.`)
  if (edits.length > 0) stale = true

  const count = modules.reduce((sum, module) => sum + module.appDelegateSubscribers.length + module.sceneDelegateSubscribers.length, 0)
  if (!stale) console.log(`Lifecycle hooks are up to date: ${count} subscribers.`)
  if (check && stale) process.exitCode = 1
}

main()
