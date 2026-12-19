// ide/vscode/src/extension.ts — M25.E1 entry (thin client).
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — M25.E1 entry for the bb_lsp VS Code extension: a thin
// client that resolves and launches the bb_lsp server, wires the
// LanguageClient, owns the activation budget, the status bar surface, command
// registration, and the webview panel entry points. All intelligence lives in
// src/lsp/; this file owns no language set, no analysis, and no renderer.
//
// WHICH TOOL IT SERVES — bb-lsp-vscode (the VS Code-family extension client).
//
// WHY IT IS SHAPED THIS WAY — activate() is a measured, bounded operation
// (contract §7.3); language coverage is derived from the single launch-set
// owner (src/lsp/launch_languages.ts) so the client can never silently stop
// serving a language the server serves; every status-bar badge carries a
// command so no badge is dead; panels are placed through the single P1
// decision (ide/vscode/src/panel-placement.ts) and reused.
//
// WHERE ITS EVIDENCE LIVES — activation measurement: this file (activate()
// wall clock, report.withinBudget), gated by `npx tsc --noEmit -p ide/vscode`
// and `node ./esbuild-extension.mjs`; language list: src/lsp/launch_languages.ts
// (14 launch languages, drift-gated by script/m25/verify-packaging.ts and by
// the build-script lockstep asserted in esbuild-extension.mjs); panel
// placement: panel-placement.ts, used by graph-panel.ts, hub-panel.ts,
// impact-panel.ts; frames: validation/m55/frames/live-7/7-status.png,
// live-8/7-status.png, live-10/7-status.png (a status notification collapsed
// to one line — fixed by the M55.V1 status surface in status-markup.ts).
//
// EDIT TOGETHER WHEN THIS FILE CHANGES — ide/vscode/package.json
// (activationEvents must match the launch set; the build fails on drift),
// esbuild-extension.mjs (asserts the same lockstep and stages grammar wasms
// per launch language), status-model.ts (per-language claim levels indexed by
// LAUNCH_LANGUAGES), panel-placement.ts (the P1 placement decision this file
// consumes via resolvePlacementFromSettings).
//
// CONTRACTS IT MUST NOT BREAK — contract §7.3 activation budget (measured and
// surfaced, a miss is a failed gate); contract §9 language onboarding (no
// unapproved language surfaces in the client); contract §4 (crash evidence
// never silent); M55.P1 (activeGroup default, preserveFocus honored, panels
// reused never duplicated).
//
// The extension stays thin: all intelligence lives in bb_lsp. This file owns
// exactly three E1 responsibilities:
//   1. Activation within the declared budget (contract §7.3): activate()
//      → client ready is measured with a wall clock and reported; a budget
//      miss is surfaced, never hidden. The declared budget is a setting
//      (`bbLsp.activationBudgetMs`) so the number is declared, not folklore.
//   2. LanguageClient wiring per the resolved launch (server-resolution.ts):
//      node + dist preferred, bun + source declared fallback, traceable via
//      bbLsp.trace.server.
//   3. Crash/error surface: a server crash or version mismatch shows a
//      visible message with a restart action — never silent feature absence
//      (issue #499 acceptance criterion).
//
// Activation discipline (budget): activate() only starts the client and
// returns; progress UX is E2 scope. All work here is non-blocking and the
// client start is awaited within the measured window.

import { workspace, window, commands, ExtensionContext, StatusBarAlignment, StatusBarItem, ProgressLocation, MarkdownString, type WebviewPanel } from "vscode"
import { accessSync, constants, statSync } from "node:fs"
import path from "node:path"
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  State,
  ErrorAction,
  CloseAction,
} from "vscode-languageclient/node"
import { resolveServerLaunch, versionDecision, ServerLaunch, SourceMode } from "./server-resolution"
import { createAutoIndexMachine, AutoIndexMachine } from "./auto-index"
import { renderStatus, StatusInput, StaleMarkerInput } from "./status-model"
import { LAUNCH_LANGUAGES, type LaunchLanguage } from "../../../src/lsp/launch_languages"
// M55.V1: the status SURFACE — the pure markup owner + the ONE webview shell
// and placement helper every panel uses (no second style or placement rule).
import { renderStatusMarkup, statusSurfaceState, type StatusSurfaceInput } from "./status-markup"
import { resolvePlacementFromSettings } from "./graph-panel"
import { panelKey, PanelRegistry } from "./panel-placement"
import { buildWebviewHtml } from "../../../script/m26/webview-html"

export const BB_ACTIVATION_BUDGET_SETTING = "bbLsp.activationBudgetMs"
export const BB_MIN_SERVER_VERSION_SETTING = "bbLsp.minServerVersion"
export const BB_SERVER_PATH_SETTING = "bbLsp.serverPath"
export const BB_SOURCE_MODE_SETTING = "bbLsp.sourceMode"

/** VS Code language id for each launch language. Identity today — declared as
 *  a table so a future rename (for example the server calling it "c++" while
 *  VS Code uses "cpp") is one visible, build-gated change instead of a second
 *  silent list. Lockstep with src/lsp/launch_languages.ts is enforced by the
 *  type system (Record<LaunchLanguage, string>) and by the build-script
 *  assertion in esbuild-extension.mjs. */
export const VSCODE_LANGUAGE_ID: Record<LaunchLanguage, string> = {
  java: "java",
  groovy: "groovy",
  kotlin: "kotlin",
  scala: "scala",
  typescript: "typescript",
  javascript: "javascript",
  python: "python",
  zig: "zig",
  go: "go",
  rust: "rust",
  c: "c",
  cpp: "cpp",
  vue: "vue",
  svelte: "svelte",
  // E1, MEASURED DEFECT: the three ids below were identity-mapped ("VS Code
  // language ids are identity mappings for these languages"), and that premise is
  // FALSE for exactly these three. Read from the installed VS Code's own builtin
  // declarations (/usr/share/code/resources/app/extensions/):
  //   typescript-basics : .tsx -> "typescriptreact"   (NOT "tsx")
  //   shellscript       : .sh  -> "shellscript"       (NOT "bash")
  //   make              : .mk  -> "makefile"          (NOT "make")
  // Because `activationEvents` mirrors this table, `onLanguage:tsx` / `:bash` /
  // `:make` never fired and the documentSelector never matched: the extension
  // never ACTIVATED for TypeScript React, Bash or Makefile files, so every bb
  // feature was absent for three launch languages.
  tsx: "typescriptreact",
  html: "html",
  css: "css",
  scss: "scss",
  sass: "sass",
  json: "json",
  yaml: "yaml",
  toml: "toml",
  markdown: "markdown",
  xml: "xml",
  graphql: "graphql",
  protobuf: "protobuf",
  sql: "sql",
  perl: "perl",
  ruby: "ruby",
  php: "php",
  lua: "lua",
  elixir: "elixir",
  erlang: "erlang",
  haskell: "haskell",
  clojure: "clojure",
  julia: "julia",
  r: "r",
  bash: "shellscript",
  powershell: "powershell",
  make: "makefile",
  swift: "swift",
  dart: "dart",
  csharp: "csharp",
  fsharp: "fsharp",
  nim: "nim",
  vb: "vb",
  vba: "vba",
  matlab: "matlab",
  clean: "clean",
  solidity: "solidity",
  hcl: "hcl",
  terraform: "terraform",
} as const

export type ActivationReport = {
  /** activate() → control returned to the editor (§7.3 regime), ms. */
  activationMs: number
  /** E5: how long the client start itself took (previously unmeasured). */
  clientStartMs?: number
  /** activate() → client fully handshaken with the server, ms. */
  handshakeMs?: number
  /** Declared budget from settings at activation time. */
  declaredBudgetMs: number
  withinBudget: boolean
  launch: ServerLaunch | null
  serverVersion: string | undefined
  versionOk: boolean
  /** Last client-side connection error, recorded by the errorHandler before
   *  default semantics run — crash evidence is never silent (contract §4). */
  lastClientError?: string
}

let client: LanguageClient | null = null
let activationReport: ActivationReport | null = null
let statusItem: StatusBarItem | null = null
let autoIndex: AutoIndexMachine | null = null
let lastStaleness: StaleMarkerInput | null = null
let lastIndexMessage: string | null = null
let contextRef: ExtensionContext | null = null

/** Readable from tests/commands: the auto-index state machine (E2). */
export function getAutoIndexMachine(): AutoIndexMachine | null {
  return autoIndex
}

/** E5 bridge: the extension's real LanguageClient as the shared
 *  LspTransport (one-library rule — assertions live in the core, this is
 *  the transport adapter). Null before the client exists. */
export function getLspTransport() {
  if (client === null) return null
  return {
    request: (method: string, params: unknown) => client!.sendRequest(method, params),
    notify: (method: string, params?: unknown) => void client!.sendNotification(method, params),
    ready: async () => {
      if (client!.state !== State.Running) await client!.start()
    },
    dispose: async () => {
      /* the client is disposed by deactivation; a test bridge does not own it */
    },
  }
}

/** Readable from tests/commands: the last activation measurement. */
export function getActivationReport(): ActivationReport | null {
  return activationReport
}

function readLaunchConfig(): { mode: SourceMode; serverPath: string; minVersion: string; budgetMs: number } {
  const cfg = workspace.getConfiguration()
  const mode = cfg.get<SourceMode>(BB_SOURCE_MODE_SETTING) ?? "auto"
  const serverPath = cfg.get<string>(BB_SERVER_PATH_SETTING) ?? ""
  // The fallback is the manifest's declared default, kept equal to it by
  // `script/m25/verify-packaging.ts` G4: a fallback BELOW the manifest would accept a server
  // the manifest rejects, so the two must state one version.
  const minVersion = cfg.get<string>(BB_MIN_SERVER_VERSION_SETTING) ?? "0.2.4"
  const budgetMs = cfg.get<number>(BB_ACTIVATION_BUDGET_SETTING) ?? 150
  return { mode, serverPath, minVersion, budgetMs }
}

/**
 * The Node EXECUTABLE, not the string "node" — resolved, or reported missing.
 *
 * WHY THIS IS NOT A BARE NAME (measured 2026-10-07, VS Code 1.140.0, macOS).
 * `launch.runtime` was the literal `"node"`, resolved against the PATH the
 * editor inherited. On this machine node lives at `~/.local/node/bin/node` and
 * is NOT on the default PATH, so VS Code started, the extension activated, and
 * the server never launched. The user saw a status bar reading `bb: server
 * down` and a notification saying "client: couldn't create connection to
 * server" — naming neither node nor PATH, on a machine where node is installed
 * and working. A GUI application does not inherit a shell's PATH, so "node" is
 * on the developer's terminal PATH says nothing about whether the editor can
 * find it.
 *
 * WHAT THIS MUST NOT BE. The obvious fallback — run the editor's own binary with
 * `ELECTRON_RUN_AS_NODE=1` — was implemented, measured, and REMOVED. It starts
 * and answers `initialize`, which is exactly why it is dangerous: the failure
 * only appears on the first real request, as
 *
 *   The module '.../better-sqlite3/build/Release/better_sqlite3.node' was
 *   compiled against a different Node.js version
 *
 * Electron's Node ABI is not Node's ABI, and this server loads a native module.
 * A fallback that looks healthy and fails later, with an error about a build
 * artifact, is worse than no fallback: it converts a clear "node is missing"
 * into a puzzling "the module was compiled against a different version".
 *
 * So: a REAL node is looked for on PATH, then at the usual install prefixes,
 * and if none is found the caller is told exactly that, with what was searched.
 */
export function resolveNodeExecutable(
  env: Record<string, string | undefined> = process.env,
  home: string = process.env.HOME ?? "",
): { command: string; searched: string[] } | { error: string; searched: string[] } {
  const searched: string[] = []

  // 1. PATH, as the process actually received it.
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (dir === "") continue
    const candidate = path.join(dir, "node")
    searched.push(candidate)
    if (isExecutable(candidate)) return { command: candidate, searched }
  }

  // 2. The prefixes a node install actually lives under when it is not on PATH.
  const prefixes = [
    // `~/.local/node/bin` is where the node-install/node-build layout puts a
    // non-system node on macOS, and it is the prefix this very machine uses —
    // found by measurement, not by guessing at convention.
    home === ""
      ? []
      : [
          path.join(home, ".local", "node", "bin"),
          path.join(home, ".local", "bin"),
          path.join(home, ".nvm", "current", "bin"),
          path.join(home, ".volta", "bin"),
          path.join(home, ".bun", "bin"),
        ],
    "/usr/local/bin",
    "/opt/homebrew/bin",
    "/usr/bin",
    "/snap/bin",
  ]
  for (const dir of prefixes.flat()) {
    const candidate = path.join(dir, "node")
    if (searched.includes(candidate)) continue
    searched.push(candidate)
    if (isExecutable(candidate)) return { command: candidate, searched }
  }

  return {
    error:
      "A real Node.js executable was not found, and the server cannot start without one: it loads better-sqlite3, a native module, so the editor's own bundled runtime cannot stand in (its ABI differs and every request would fail with \"compiled against a different Node.js version\").",
    searched,
  }
}

/** True when `p` is a file this process may execute. Fails closed. */
function isExecutable(p: string): boolean {
  try {
    return statSync(p).isFile() && accessSync(p, constants.X_OK) === undefined
  } catch {
    return false
  }
}

function buildServerOptions(launch: ServerLaunch): ServerOptions {
  const args = [...launch.runtimeArgs, launch.entryPath, "--dir", workspaceRoot()]
  if (launch.runtime !== "node") {
    return { run: { command: launch.runtime, args }, debug: { command: launch.runtime, args } }
  }
  const resolved = resolveNodeExecutable()
  if ("error" in resolved) {
    // Loud and specific. The old behaviour spawned the bare name, the spawn
    // failed, and the user was told only that a connection could not be made.
    void window.showErrorMessage(
      `Backbencher: ${resolved.error}\nSearched: ${resolved.searched.slice(0, 8).join(", ")}${resolved.searched.length > 8 ? ", …" : ""}\n` +
        `Add Node to the PATH VS Code sees, or set bbLsp.serverPath.`,
    )
    throw new Error(resolved.error)
  }
  const options = { env: { ...process.env } }
  return {
    run: { command: resolved.command, args, options },
    debug: { command: resolved.command, args, options },
  }
}

function workspaceRoot(): string {
  // Loud invariant, never a guess: activate() refuses before any launch when
  // there is no workspace folder (workspaceRootOrNull), so reaching here with
  // null is a programming error — throw, never fall back to process.cwd().
  const root = workspaceRootOrNull()
  if (root === null) throw new Error("bb_lsp: no workspace folder — activate() must refuse before resolving a launch")
  return root
}

/** Declared-absence guard: a single-file (or untitled) window has NO workspace
 *  folder. The old fallback silently started the server against
 *  `process.cwd()` — the extension host's cwd, an arbitrary directory — so the
 *  server indexed and watched the WRONG project while the status surface
 *  looked alive (found live, 2026-09-12: hovering a single file showed
 *  "stale" against the wrong root). Starting against a guessed root is a
 *  silent misbehavior; refusing is the honest act. Returns null when there is
 *  no workspace; callers must surface that, never fall back. */
function workspaceRootOrNull(): string | null {
  const folders = workspace.workspaceFolders
  if (!folders || folders.length === 0) return null
  return folders[0]!.uri.fsPath
}

/** Format the honest launch line for the status surface (E3 renders it as the
 *  status item's tooltip). E8 correction: there is no output channel in this
 *  extension, so that half of the claim is removed rather than left standing. */
export function describeLaunch(launch: ServerLaunch): string {
  const label: Record<ServerLaunch["kind"], string> = {
    "dist-workspace": "compiled dist (workspace)",
    "dist-bundled": "compiled dist (bundled)",
    explicit: launch.isFallback ? "explicit path (source via bun)" : "explicit path (dist)",
    "source-bun": "source via bun (declared fallback)",
  }
  return `${label[launch.kind]} — ${launch.entryPath}`
}

async function startClient(context: ExtensionContext, report: ActivationReport): Promise<void> {
  if (report.launch === null) return
  const serverOptions = buildServerOptions(report.launch)
  const clientOptions: LanguageClientOptions = {
    // Derived from the single launch-set owner (src/lsp/launch_languages.ts)
    // through the declared mapping table — never a second list. A wave that
    // adds language N+1 flows here automatically; the build fails if package.json
    // activationEvents drifts (see esbuild-extension.mjs).
    documentSelector: LAUNCH_LANGUAGES.map((language) => ({
      scheme: "file",
      language: VSCODE_LANGUAGE_ID[language],
    })),
    initializationOptions: {},
    // Hover links must fire (measured editor behavior, 2026-09-05): VS Code
    // only executes `command:` URIs in Markdown marked TRUSTED. No repo record
    // captures this — it is a platform constraint, and this file works around
    // it by trusting our own server-composed Markdown (our own `bb.*`
    // commands, self-produced content).
    // OUR OWN server — self-produced content with our own bb.* commands — so
    // trusting it is safe and is what makes the actions clickable. Middleware
    // stamps every MarkdownString the client hands to the hover UI.
    middleware: {
      provideHover: (document, position, token, next) => {
        const result = next(document, position, token)
        if (result === null || result === undefined) return result
        return Promise.resolve(result).then((hover) => {
          const parts = Array.isArray(hover?.contents) ? hover!.contents : hover?.contents ? [hover!.contents] : []
          for (const part of parts) {
            if (part instanceof MarkdownString) part.isTrusted = true
          }
          return hover
        })
      },
    },
    // Crash evidence, never silence: record WHY the connection closed before
    // delegating to the default handler's semantics. E5's editor leg showed
    // the client stopping mid-session with zero diagnostics — the default
    // handler swallows the reason silently. (E8 correction: this extension has no
    // output channel, so the reason is surfaced through the status item instead.)
    errorHandler: {
      error: (error, message, count) => {
        const report = activationReport
        if (report !== null) report.lastClientError = `${error?.message ?? String(error)}${message ? ` :: ${String(message)}` : ""} (count ${String(count)})`
        window.showErrorMessage(`bb_lsp connection error: ${activationReport?.lastClientError ?? "unknown"}`)
        return { action: ErrorAction.Continue }
      },
      closed: () => {
        const report = activationReport
        const prior = report?.lastClientError
        if (report !== null) report.lastClientError = "connection closed" + (prior ? ` after: ${prior}` : " by server (no prior error recorded)")
        window.showErrorMessage("bb_lsp connection closed — navigation features are off. Use 'Restart bb_lsp' to recover.", "Restart bb_lsp").then((choice) => {
          if (choice === "Restart bb_lsp") void commands.executeCommand("bbLsp.restartServer")
        })
        return { action: CloseAction.DoNotRestart }
      },
    },
  }
  client = new LanguageClient("bbLsp", "Backbencher Brain (bb_lsp)", serverOptions, clientOptions)

  // Crash/error surface: never silent. A stopped-unexpectedly client offers
  // a restart action; a version mismatch (checked in onReady) disables
  // features with a visible message carrying the remediation text.
  client.onDidChangeState((event) => {
    if (event.newState === State.Stopped && activationReport !== null && activationReport.versionOk) {
      void window
        .showErrorMessage("bb_lsp server stopped unexpectedly. Navigation features are off.", "Restart bb_lsp")
        .then((choice) => {
          if (choice === "Restart bb_lsp") void commands.executeCommand("bbLsp.restartServer")
        })
    }
  })

  // Trace: the client id "bbLsp" makes vscode-languageclient honor the
  // `bbLsp.trace.server` setting (off/messages/verbose) natively — no manual
  // plumbing needed or allowed here.
  context.subscriptions.push(client)
  await client.start()

  if (client.state === State.Running) {
    // Version-compatibility check: initializeResult.serverInfo.version vs
    // the declared minimum. Mismatch → features off + visible message.
    const initializeResult = client.initializeResult
    const decision = versionDecision(
      initializeResult?.serverInfo?.version,
      readLaunchConfig().minVersion,
    )
    report.serverVersion = initializeResult?.serverInfo?.version
    report.versionOk = decision.ok
    if (!decision.ok) {
      void window.showErrorMessage(decision.message, "Restart bb_lsp").then((choice) => {
        if (choice === "Restart bb_lsp") void commands.executeCommand("bbLsp.restartServer")
      })
    }
  }
}

export async function activate(context: ExtensionContext): Promise<unknown> {
  const startedAt = Date.now()
  const { mode, serverPath, minVersion, budgetMs } = readLaunchConfig()
  // Assigned after launch resolution; null until then. The restart command
  // below closes over it — registration runs before any early return, so the
  // command id exists on every badge path even when report never materializes.
  let report: ActivationReport | null = null

  // DEFECT 2 fix (M55): register every command BEFORE any early return so the
  // command id always exists — a badge whose click does nothing is a dead
  // badge. Registration has no launch dependency, so it runs first and every
  // badge path below sets statusItem.command at creation time.
  commands.registerCommand("bbLsp.restartServer", async () => {
    const r = activationReport ?? report
    if (r === null) return
    if (client !== null) await client.stop()
    await startClient(context, r)
  })
  commands.registerCommand("bbLsp.showGraph", async () => {
    const editor = window.activeTextEditor
    if (editor === undefined) {
      void window.showErrorMessage("Backbencher Graph: open a file and place the cursor on a symbol first.")
      return
    }
    const selection = editor.selection
    // E10, MEASURED DEFECT: `getText(range?)` — when the range argument is
    // `undefined`, VS Code returns the WHOLE DOCUMENT, not undefined. So on a
    // cursor that is not on a word, `getWordRangeAtPosition` yields undefined and
    // this passed the ENTIRE FILE TEXT as the symbol name to the graph panel. The
    // guard below could not catch it: it tested `word === undefined`, but `word`
    // was a string (the whole file), so the check was unreachable for the case it
    // was written for. On a large file that is a multi-megabyte symbol name sent
    // to the server, and every such click reported "symbol not found" for a reason
    // nobody could see.
    //
    // The range is resolved FIRST and the emptiness test is on the RANGE; text is
    // only read when there is a real range to read.
    const range = selection.isEmpty ? editor.document.getWordRangeAtPosition(selection.active) : selection
    if (range === undefined) {
      void window.showErrorMessage("Backbencher Graph: place the cursor on a symbol first.")
      return
    }
    const word = editor.document.getText(range)
    if (word.length === 0) {
      void window.showErrorMessage("Backbencher Graph: place the cursor on a symbol first.")
      return
    }
    const { showGraphPanel } = await import("./graph-panel")
    // M55.T1: the defining file rides the request — same-name members resolve
    // through the index's own truth, never by guessing (Truth Rule 2).
    await showGraphPanel(word, { client, cspSource: "" }, context, editor.document.uri.fsPath)
  })
  commands.registerCommand("bbLsp.showServerStatus", () => void showStatusPanel(context))
  // E3 status surface commands (declared in the manifest).
  commands.registerCommand("bbLsp.showStatusPanel", () => void showStatusPanel(context))
  commands.registerCommand("bbLsp.indexNow", () => void indexNow())
  // M42.H2 + H4: hover link actions (bb.openUsage / bb.openDefinition /
  // bb.showAllUsages / bb.openGraph / bb.openImpact / bb.showCallHierarchy) —
  // the clickable targets of the rich hover body. The webview actions get the
  // REAL client so panels resolve symbols server-side (never client-guessed).
  const { registerHoverCommands } = await import("./hover-commands")
  // Live getter, NOT a value: this runs before startClient() assigns the
  // module-level client, so capturing `client` here would freeze the hover
  // actions at null and every bb.openGraph / bb.openImpact panel would
  // render "bb_lsp is not running" forever (measured 2026-09-06; evidence:
  // this file, activation order — registration precedes startClient()).
  registerHoverCommands(context, { getClient: () => client, cspSource: "" })
  // Staleness follows the active editor; status renders after every change.
  context.subscriptions.push(
    window.onDidChangeActiveTextEditor(() => {
      void refreshStaleness().then(refreshStatus)
    }),
  )

  // Declared refusal BEFORE resolution: without a workspace folder there is no
  // project to index — no silent cwd guess (see workspaceRootOrNull).
  const wsRoot = workspaceRootOrNull()
  if (wsRoot === null) {
    statusItem = window.createStatusBarItem(StatusBarAlignment.Right, 90)
    statusItem.name = "Backbencher Brain"
    context.subscriptions.push(statusItem)
    statusItem.text = "$(info) bb: no workspace"
    statusItem.tooltip = "bb_lsp is not started: this window has no workspace folder (a single opened file is not a project). Open the project's folder to enable the Backbencher index."
    statusItem.command = "bbLsp.showStatusPanel"
    statusItem.show()
    return { activationMs: Date.now() - startedAt, declaredBudgetMs: budgetMs, withinBudget: true, launch: null, serverVersion: undefined, versionOk: false, noWorkspace: true }
  }
  const launchResult = resolveServerLaunch({
    workspaceRoot: wsRoot,
    extensionRoot: context.extensionUri.fsPath,
    mode,
    explicitServerPath: serverPath,
  })
  report = {
    activationMs: 0,
    declaredBudgetMs: budgetMs,
    withinBudget: false,
    launch: "error" in launchResult ? null : launchResult,
    serverVersion: undefined,
    versionOk: false,
  }
  activationReport = report

  statusItem = window.createStatusBarItem(StatusBarAlignment.Right, 90)
  statusItem.name = "Backbencher Brain"
  context.subscriptions.push(statusItem)
  statusItem.text = "$(sync~spin) bb: starting"
  statusItem.command = "bbLsp.showStatusPanel"
  statusItem.show()

  if (report.launch === null) {
    const message = "error" in launchResult ? launchResult.error : "bb_lsp could not be resolved."
    statusItem.text = "$(error) bb: no server"
    statusItem.tooltip = message
    statusItem.command = "bbLsp.showStatusPanel"
    void window.showErrorMessage(message, "Show docs").then((choice) => {
      if (choice === "Show docs") void commands.executeCommand("vscode.open", "https://github.com/ishaq2321/backbencher-brain")
    })
    report.activationMs = Date.now() - startedAt
    report.withinBudget = report.activationMs <= budgetMs
    return
  }

  // Await client start inside the measured window (activation budget).
  // §7.3 measures the extension's OWN synchronous activation cost (resolve
  // launch, construct client, return control to the editor). The server
  // handshake completes asynchronously and is surfaced separately as
  // handshakeMs — the user can act on the editor immediately either way
  // (E2 auto-index runs strictly after this point, non-blocking).
  //
  // E5, MEASURED DEFECT: this was
  //   await Promise.race([clientStart, new Promise((r) => setTimeout(r, 0))])
  // which resolves on the NEXT MACROTASK regardless of whether `clientStart`
  // completed. So `activationMs` measured one tick — single-digit milliseconds —
  // and `withinBudget` was ALWAYS true. The status panel then printed that number
  // as a measured fact ("activation: 3ms (declared budget 250ms)"): a fabricated
  // measurement presented as an honest one, which is the §14 Truth Rule 1 defect
  // in the surface that exists to report truth.
  //
  // What §7.3 actually claims is the cost of getting the extension out of the way,
  // so BOTH halves are now measured and reported separately:
  //   activationMs  — synchronous work up to the moment control returns to the
  //                   editor, with the client start NOT awaited (this is the
  //                   number the budget is about);
  //   clientStartMs — how long the client start actually took;
  //   handshakeMs   — when the server handshake completed.
  // The budget verdict uses `activationMs`, which is now a real elapsed
  // measurement rather than a race the timer always won.
  const clientStart = startClient(context, report)
  report.activationMs = Date.now() - startedAt
  report.withinBudget = report.activationMs <= budgetMs
  const clientStartBeganAt = Date.now()
  await clientStart.catch(() => {})
  report.handshakeMs = Date.now() - startedAt
  report.clientStartMs = report.handshakeMs - (clientStartBeganAt - startedAt)

  if (report.launch !== null && report.versionOk) {
    statusItem.text = "$(check) bb"
    statusItem.tooltip = `bb_lsp ready — ${describeLaunch(report.launch)} — activation ${report.activationMs} ms (budget ${budgetMs} ms)`
  } else if (report.launch !== null) {
    statusItem.text = "$(error) bb: version"
    statusItem.tooltip = "bb_lsp server version does not satisfy the declared minimum; features off."
  }

  // E2 auto-index flow: started strictly after the measured activation
  // window, never awaited by activate() (non-blocking guarantee).
  if (report.versionOk) beginAutoIndexFlow()

  // E3: initial honest render (server down/no-index render their failures
  // with actions — never a blank or optimistic surface).
  void refreshStaleness().then(refreshStatus)

  // Extension API surface (VS Code: ext.exports IS activate()'s return
  // value). Exposes the inspection/test bridge without reaching into
  // module state.
  return {
    getActivationReport: () => activationReport,
    getAutoIndexMachine: () => autoIndex,
    getLspTransport,
    refreshStatus,
    refreshStaleness,
  }
}

export function deactivate(): Thenable<void> | undefined {
  return client?.stop()
}

// ---------------------------------------------------------------------------
// E3: status surface. The single render path for the status bar — every fact
// goes through status-model.renderStatus so the render laws (stale ⇒ visible
// badge, unknown ⇒ never fresh, undeclared ⇒ never invented, failure ⇒
// action) hold everywhere. Issue #501.
// ---------------------------------------------------------------------------

/** Ask the server for the active file's staleness. Declared absence (the
 *  M24 server surface has no bb/staleness method yet) renders as UNKNOWN —
 *  treated as stale, never as fresh (silence is guilt). */
async function refreshStaleness(): Promise<void> {
  const editor = window.activeTextEditor
  if (client === null || client.state !== State.Running || editor === undefined) {
    lastStaleness = null
    return
  }
  try {
    const marker = (await client.sendRequest("bb/staleness", { uri: editor.document.uri.toString() })) as StaleMarkerInput | null
    lastStaleness = marker
  } catch {
    // Declared absence or transport failure: unknown, treated as stale.
    lastStaleness = { stale: true, status: "unknown", pendingReindex: false }
  }
}

/** Build the honest StatusInput from live state and render it. */
export function refreshStatus(): void {
  if (statusItem === null) return
  const input: StatusInput = {
    server: {
      up: client !== null && client.state === State.Running,
      version: activationReport?.serverVersion ?? null,
      versionOk: activationReport?.versionOk ?? false,
    },
    // Law-budget (contract §6/§7.3): the measured activation cost is user-
    // visible on the status surface — a budget miss degrades the badge and
    // the tooltip says so; it is never hidden behind a clean check.
    budget: activationReport
      ? { activationMs: activationReport.activationMs, declaredBudgetMs: activationReport.declaredBudgetMs, withinBudget: activationReport.withinBudget }
      : null,
    // E8: carry the failure REASON through, so the tooltip can state it rather
    // than redirecting the reader to an output channel that was never built.
    index: {
      phase: autoIndex?.state.phase ?? "no-index",
      ...(autoIndex?.state.phase === "failed" ? { error: autoIndex.state.error } : {}),
    },
    staleness: lastStaleness,
    language: window.activeTextEditor?.document.languageId ?? null,
  }
  const view = renderStatus(input)
  statusItem.text = view.badge
  const lines = [...view.tooltipLines]
  if (lastIndexMessage !== null) lines.push(`last event: ${lastIndexMessage}`)
  lines.push(...view.perLanguage.map((p) => `${p.language}: ${p.level} (${p.description})`))
  if (view.staleBadge !== null) lines.unshift(`⚠ STALE MARKER ACTIVE — results for this file may be wrong`)
  statusItem.tooltip = lines.join("\n")
  statusItem.command = "bbLsp.showStatusPanel"
}

/** The full panel: every fact, the per-language evidence table, and the
 *  remediation actions for any failure state (law-failure). */
export async function showStatusPanel(context?: ExtensionContext): Promise<void> {
  const input: StatusInput = {
    server: {
      up: client !== null && client.state === State.Running,
      version: activationReport?.serverVersion ?? null,
      versionOk: activationReport?.versionOk ?? false,
    },
    // Law-budget (contract §6/§7.3): the measured activation cost is user-
    // visible on the status surface — a budget miss degrades the badge and
    // the tooltip says so; it is never hidden behind a clean check.
    budget: activationReport
      ? { activationMs: activationReport.activationMs, declaredBudgetMs: activationReport.declaredBudgetMs, withinBudget: activationReport.withinBudget }
      : null,
    // E8: carry the failure REASON through, so the tooltip can state it rather
    // than redirecting the reader to an output channel that was never built.
    index: {
      phase: autoIndex?.state.phase ?? "no-index",
      ...(autoIndex?.state.phase === "failed" ? { error: autoIndex.state.error } : {}),
    },
    staleness: lastStaleness,
    language: window.activeTextEditor?.document.languageId ?? null,
  }
  const view = renderStatus(input)
  // M55.V1 (measured 2026-09-13): the facts used to go into a notification —
  // and VS Code renders a notification as ONE line, so the frame
  // validation/m55/frames/live-8/7-status.png showed only "launch: compiled
  // dist (bundled) — …" while every evidence level, the budget and the
  // staleness marker were collapsed away.
  // The facts now render on a real, readable, screenshot-able surface; the
  // notification is kept ONLY for the remediation buttons, and its single line
  // is short by construction so nothing is lost in it.
  await showStatusSurface(view, input, context)
  if (view.actions.length > 0) {
    const summary = `Backbencher status: ${input.server.up ? "server running" : "SERVER DOWN"}${view.staleBadge !== null ? " · stale marker active" : ""} — ${view.actions.length} action(s)`
    const choice = await window.showInformationMessage(summary, ...view.actions.map((a) => a.title))
    const action = view.actions.find((a) => a.title === choice)
    if (action !== undefined) void commands.executeCommand(action.command)
  }
}

/** The status surface (M55.V1): one panel, reused, rendered from the model's
 *  own lines through the PURE markup owner. The panel keeps focus (Truth Rule
 *  6) — the facts belong on screen without taking the user's cursor out of
 *  their file; the remediation buttons live in the notification. */
const STATUS_PANELS = new PanelRegistry<WebviewPanel>()
const STATUS_PANEL_KEY = panelKey("status", "status", undefined)

function buildStatusHtml(view: ReturnType<typeof renderStatus>, input: StatusInput, cspSource: string): string {
  const surface: StatusSurfaceInput = {
    lines: view.tooltipLines,
    // The launch / version / cost facts (previously their own notification).
    serverFacts: serverProvenanceLines(),
    staleBadge: view.staleBadge,
    // Declared absence: with no active editor the model's per-file facts do
    // not exist. Saying so is the honest form of an empty table.
    noActiveFileNote:
      input.language === null ? "No active editor — the per-file facts (freshness, language level) are not claimed. Open a file to see them." : null,
    perLanguage: view.perLanguage,
    actions: view.actions,
  }
  return buildWebviewHtml({ cspSource, stateJson: statusSurfaceState(surface), bodyMarkup: renderStatusMarkup(surface) }).html
}

/** The server-provenance lines, from the activation report (null report =>
 *  nothing claimed: an unreported fact is declared absent, never invented). */
export function serverProvenanceLines(): string[] {
  const r = activationReport
  if (r === null) return ["server provenance: not reported yet — activation has not completed in this session"]
  return [
    `launch: ${r.launch ? describeLaunch(r.launch) : "unresolved"}`,
    `server version: ${r.serverVersion ?? "(not reported)"}`,
    `version ok: ${r.versionOk ? "yes" : "no"}`,
    `activation: ${r.activationMs} ms (declared budget ${r.declaredBudgetMs} ms, ${r.withinBudget ? "within" : "MISSED"})`,
  ]
}

async function showStatusSurface(view: ReturnType<typeof renderStatus>, input: StatusInput, context?: ExtensionContext): Promise<void> {
  // cspSource "" matches the other panels: the shell's policy is
  // default-src 'none' with nonce-bound local styles/scripts, so no remote
  // origin is ever needed.
  const cspSource = ""
  const existing = STATUS_PANELS.get(STATUS_PANEL_KEY)
  if (existing !== null) {
    existing.webview.html = buildStatusHtml(view, input, cspSource)
    existing.reveal(undefined, true)
    return
  }
  const placement = resolvePlacementFromSettings()
  const panel = window.createWebviewPanel(
    "bbStatus",
    "Backbencher Status",
    { viewColumn: placement.viewColumn, preserveFocus: placement.preserveFocus },
    { enableScripts: false, localResourceRoots: [] },
  )
  context?.subscriptions.push(panel)
  STATUS_PANELS.set(STATUS_PANEL_KEY, panel)
  panel.onDidDispose(() => STATUS_PANELS.delete(STATUS_PANEL_KEY))
  panel.webview.html = buildStatusHtml(view, input, cspSource)
}

// ---------------------------------------------------------------------------
// E2: auto-index on open. Fire-and-forget AFTER the activation budget window
// (issue #500: editor startup never blocked). Consent before any indexing;
// scale estimate shown in the consent dialog; progress notification with a
// working cancel that terminates the index process.
// ---------------------------------------------------------------------------

/** User-invoked indexing (also the panel's failure remediation). */
export async function indexNow(): Promise<void> {
  if (autoIndex === null) {
    beginAutoIndexFlow()
    return
  }
  if (autoIndex.state.phase === "awaiting-consent") {
    const ai = autoIndex
    await window.withProgress(
      { location: ProgressLocation.Notification, title: "bb_lsp: indexing workspace", cancellable: true },
      async (_progress, token) => {
        token.onCancellationRequested(() => ai.cancel())
        const done = new Promise<void>((resolve) => {
          const off = ai.onProgress((event) => {
            if (event.phase === "ready" || event.phase === "cancelled" || event.phase === "failed") {
              off()
              resolve()
            }
          })
        })
        await ai.decideConsent(true)
        await done
      },
    )
  } else if (autoIndex.state.phase !== "indexing" && autoIndex !== null) {
    await autoIndex.start("granted")
  }
  refreshStatus()
}

// ---------------------------------------------------------------------------
// E2: auto-index on open. Fire-and-forget AFTER the activation budget window
// (issue #500: editor startup never blocked). Consent before any indexing;
// scale estimate shown in the consent dialog; progress notification with a
// working cancel that terminates the index process.
// ---------------------------------------------------------------------------

export function beginAutoIndexFlow(): void {
  const root = workspaceRoot()
  // Declared mode surface (manifest `bbLsp.autoIndexMode`); the machine also
  // accepts BB_AUTOINDEX_MODE for headless/E5 runs. Default: ask.
  const settingMode = workspace.getConfiguration().get<"ask" | "never">("bbLsp.autoIndexMode") ?? "ask"
  const machine = createAutoIndexMachine({
    root,
    // Precedence (declared): an explicitly-set BB_AUTOINDEX_MODE in the
    // process env (headless/test orchestrators) wins over the workspace
    // setting — otherwise the extension silently overrides its caller.
    env: { ...process.env, BB_AUTOINDEX_MODE: process.env.BB_AUTOINDEX_MODE ?? settingMode },
  })
  autoIndex = machine
  const unsubscribe = machine.onProgress((event) => {
    lastIndexMessage = event.message
    refreshStatus()
  })
  void machine.start("not-granted").then(async () => {
    if (machine.state.phase === "ready") return // existing index — nothing to ask
    if (machine.state.phase !== "awaiting-consent") return // declined mode or failure
    const scale = machine.state.scale
    const choice = await window.showInformationMessage(
      `Backbencher Brain found no index for this workspace. ${scale.message}\n\nBuild the index now? (${scale.files} source files)`,
      "Index now",
      "Not now",
    )
    if (choice !== "Index now") {
      unsubscribe()
      return // no indexing without explicit consent
    }
    // Progress surface with a cancel that actually terminates the process.
    await window.withProgress(
      { location: ProgressLocation.Notification, title: "bb_lsp: indexing workspace", cancellable: true },
      async (_progress, token) => {
        token.onCancellationRequested(() => machine.cancel())
        const done = new Promise<void>((resolve) => {
          const off = machine.onProgress((event) => {
            if (event.phase === "ready" || event.phase === "cancelled" || event.phase === "failed") {
              off()
              resolve()
            }
          })
        })
        await machine.decideConsent(true)
        await done
      },
    )
    unsubscribe()
  })
}

// Re-exported for the harness (V1/E5) to assert on without reaching into
// private state.
export { ProgressLocation }
