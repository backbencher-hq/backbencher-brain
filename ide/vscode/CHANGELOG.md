# Changelog — bb-lsp-vscode

All notable changes to the Backbencher Brain VS Code extension.
Versions are pinned to the server compatibility matrix in README.md.

## Unreleased

- Fixed: the native references handoff called `editor.action.referencesTrigger`, a command VS Code
  does not define, so it threw on every invocation and the references view was unreachable. The
  handoff now uses `editor.action.goToReferences` with `references-view.findReferences` as fallback.
- Fixed: the language-id table mapped `tsx`, `bash` and `make` to their own names, but VS Code
  declares those languages as `typescriptreact`, `shellscript` and `makefile`. `activationEvents`
  mirrored the wrong ids, so the extension never activated for `.tsx`, shell or Makefile files.
  Table and manifest now carry the editor's ids.
- Fixed: "Index now" spawned `${__dirname}/index.js`, which the extension build never produces, so
  indexing failed on every installation. The index entry is now resolved against the configured
  CLI path, the bundled CLI, a workspace-local install, then `bb` on PATH; when none resolves the
  status reports the absence with the remedy instead of an opaque exit code.
- Fixed: the graph command passed the whole document as a symbol name when the cursor was not on a
  word, because `getText(undefined)` returns the full text. The word range is now resolved and
  validated before any text is read.
- Fixed: the activation budget raced the client start against a zero-delay timer, so the measured
  activation time was always a single tick and always within budget. The budget is now measured
  before the client start is awaited, and the client start's duration is reported separately.
- Fixed: the hub panel rendered a file it could not check as fresh when the staleness request
  failed. An unanswerable marker now counts as stale, matching the server's rule.
- Fixed: the hub's refresh control had no emitter, so the `requestRefresh` message could never be
  sent, and the bridge never listened for the editor's ack, so a rejected action was discarded
  silently. The control is rendered and failures surface in the panel.
- Fixed: activationEvents and the documentSelector covered only 7 of the 14
  launch languages, so Go/Rust/C/C++/Vue/Svelte/Zig files never activated the
  extension. Both lists are now derived from the single owner
  (src/lsp/launch_languages.ts) through a declared VS Code language-id table,
  and the build fails if package.json drifts from the launch set.
- Fixed: the status-bar badge's command was only set inside refreshStatus(),
  so the "no workspace" / "no server" / "version" badges were dead (click did
  nothing). The command is now set at creation time on every activate() path,
  and all commands register before any early return.
- Verified: panel placement (M55.P1) — panels open in the active group by
  default, preserveFocus is honored, and panels are reused (never duplicated)
  through PanelRegistry; no column growth on repeated hover actions by
  construction.

## 0.1.0 — v1 (The Extension), issues #499–#501

- Thin LSP client over `bb_lsp` (compiled dist preferred; source via bun is a
  declared, labeled fallback). Declared activation budget: 150 ms (§7.3) —
  measured and surfaced, a miss is a failed gate.
- Server resolution order declared: explicit path → workspace dist → bundled
  dist → bun source (labeled fallback). A server that won't state its version
  is never trusted (fail closed).
- Auto-index on open with explicit consent, scale estimate before the ask,
  cancellable progress, and resume without re-asking (#500).
- Status surface: staleness badge (stale is visible, unknown is never fresh),
  per-language evidence levels drift-gated to the generated tool doc, failure
  states with remediation actions (#501).
- Complement stance enforced: no completion, no diagnostics, no rename.
