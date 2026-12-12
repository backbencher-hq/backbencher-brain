// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 4: the byte-fidelity edge cases where a write tool
//   loses data that no refusal test can see. File ENCODING, line endings, file
//   MODE and a rollback over all three.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — every other property in this sweep is about a call
//   that was REFUSED. This one is about calls that SUCCEED: a successful edit is
//   allowed to change the symbol and nothing else, so any byte the tool rewrites
//   beyond the requested span is silent corruption. The four cases are chosen
//   because each is invisible in an ordinary diff — a latin-1 byte becomes U+FFFD,
//   a CRLF file becomes LF, a 0755 script becomes 0644, and a rollback restores
//   the WRONG bytes. The engine's own notes claim all four are handled; this arm
//   is the measurement, not a restatement of the claim.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-4-bytes.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts
//   (snapshotOf / writeBytesPreservingMode / dominantNewline / withNewline).
// CONTRACTS IT MUST NOT BREAK — every target under fixtures/sweep.
// ─────────────────────────────────────────────────────────────────────────────

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { FX, Sweep, diff, edit, resetAndIndex, treeHashes, writeAndIndex } from "./sweep-probe"

const s = new Sweep("SWEEP-4 byte fidelity: encoding, line endings, mode, rollback")

const SRC = path.join(FX, "src")

await (async () => {
  // ── 1 · a latin-1 file: a SUCCESSFUL edit must not mangle the other bytes ──
  // The engine's own note records that the snapshot used to be
  // `readFileSync(path, "utf8")`, whose U+FFFD substitution made a ROLLBACK write
  // back replacement characters — "a rollback that corrupts the file it is
  // restoring". A successful edit has the mirror hazard: if it writes the whole
  // file from a lossy string, every non-UTF-8 byte in the file is destroyed.
  {
    await resetAndIndex()
    const target = path.join(SRC, "latin.ts")
    // 0xE9 is a lone latin-1 'é' — invalid UTF-8 on its own.
    const bytes = Buffer.concat([
      Buffer.from("// caf", "ascii"), Buffer.from([0xe9]), Buffer.from(" note\nexport function latin(x: number): number {\n  return x + 1\n}\n", "ascii"),
    ])
    await writeAndIndex("src/latin.ts", bytes)
    const before = readFileSync(target)
    const res = await edit({ mode: "update", symbolName: "latin", newContent: "export function latin(x: number): number {\n  return x + 2\n}", format: false })
    const after = readFileSync(target)
    // THE CONTRACT IS REFUSAL, because a splice mode cannot round-trip arbitrary
    // bytes: every byte range it uses is an index into a DECODED string. Before the
    // fix the edit SUCCEEDED and replaced the 0xE9 with the three-byte U+FFFD
    // sequence while reporting `validated: true` — silent data loss on a success.
    s.check("bytes/latin1-splice", "the edit on a non-UTF-8 file is REFUSED", !res.ok, res.error.slice(0, 300))
    s.check("bytes/latin1-splice", "the refusal names the encoding and the file", /UTF-8/.test(res.error) && /latin\.ts/.test(res.error), res.error.slice(0, 300))
    s.check("bytes/latin1-splice", "the file is BYTE-IDENTICAL afterwards", Buffer.compare(before, after) === 0, `before=${before.length}B after=${after.length}B equal=${Buffer.compare(before, after) === 0}`)
    s.check("bytes/latin1-splice", "no U+FFFD byte sequence appeared", !after.includes(Buffer.from([0xef, 0xbf, 0xbd])), `has FFFD-bytes=${after.includes(Buffer.from([0xef, 0xbf, 0xbd]))}`)
    s.check("bytes/latin1-splice", "the 0xE9 byte SURVIVES", after.includes(Buffer.from([0xe9])), `E9=${after.includes(Buffer.from([0xe9]))}`)
    // CONTROL: `write` REPLACES the whole file from caller text, so it must still
    // work on a path holding non-UTF-8 bytes — the exemption must not be a ban.
    const w = await edit({ mode: "write", filePath: "src/latin.ts", content: "export const replaced = 1\n", format: false, overwrite: true })
    s.check("bytes/latin1-splice", "CONTROL: `write` still replaces a non-UTF-8 file (exemption is scoped)", w.ok, w.error.slice(0, 300))
    s.check("bytes/latin1-splice", "CONTROL: and it wrote the caller's text", readFileSync(target, "utf8") === "export const replaced = 1\n", JSON.stringify(readFileSync(target, "utf8")))
  }

  // ── 2 · a latin-1 file with a FAILING edit: the rollback must restore BYTES ──
  // This is the exact case the engine note describes. A rollback that restores the
  // lossy string passes every text comparison and still loses the file.
  {
    await resetAndIndex()
    const target = path.join(SRC, "latin2.ts")
    const bytes = Buffer.concat([
      Buffer.from("// caf", "ascii"), Buffer.from([0xe9]), Buffer.from([0xff]), Buffer.from(" note\nexport function lat2(x: number): number {\n  return x + 1\n}\n", "ascii"),
    ])
    await writeAndIndex("src/latin2.ts", bytes)
    const before = readFileSync(target)
    const res = await edit({ mode: "update", symbolName: "lat2", newContent: "export function lat2(x: number): number {\n  return ((((\n}", format: false })
    const after = readFileSync(target)
    s.check("bytes/latin1-rollback", "the unparseable body is REFUSED", !res.ok, res.error.slice(0, 300))
    s.check("bytes/latin1-rollback", "the rollback restored the file BYTE-FOR-BYTE", Buffer.compare(before, after) === 0, `before=${before.length}B after=${after.length}B equal=${Buffer.compare(before, after) === 0}`)
    s.check("bytes/latin1-rollback", "0xE9 and 0xFF both survive the rollback", after.includes(Buffer.from([0xe9])) && after.includes(Buffer.from([0xff])), `E9=${after.includes(Buffer.from([0xe9]))} FF=${after.includes(Buffer.from([0xff]))}`)
  }

  // ── 3 · CRLF file: an edit must not convert the file to LF ────────────────
  {
    await resetAndIndex()
    const target = path.join(SRC, "crlf.ts")
    await writeAndIndex("src/crlf.ts", "export function crlf(x: number): number {\r\n  return x + 1\r\n}\r\n")
    const res = await edit({ mode: "update", symbolName: "crlf", newContent: "export function crlf(x: number): number {\r\n  return x + 9\r\n}", format: false })
    const after = readFileSync(target, "utf8")
    s.check("bytes/crlf", "the edit succeeds", res.ok, res.error.slice(0, 300))
    s.check("bytes/crlf", "the requested change landed", after.includes("x + 9"), after.slice(0, 120))
    const loneLf = /(?<!\r)\n/.test(after)
    s.check("bytes/crlf", "NO lone LF was introduced by the edit", !loneLf, `loneLF=${loneLf} content=${JSON.stringify(after)}`)
  }

  // ── 4 · file MODE survives a successful edit ─────────────────────────────
  // renameSync replaces the inode, so a 0755 script came back 0644 until the mode
  // was carried across. An edit that silently drops permissions is a change the
  // caller never asked for and cannot see in a diff.
  {
    await resetAndIndex()
    const target = path.join(SRC, "script.ts")
    await writeAndIndex("src/script.ts", "export function scriptFn(x: number): number {\n  return x + 1\n}\n")
    chmodSync(target, 0o755)
    const before = statSync(target).mode & 0o777
    const res = await edit({ mode: "update", symbolName: "scriptFn", newContent: "export function scriptFn(x: number): number {\n  return x + 3\n}", format: false })
    const after = statSync(target).mode & 0o777
    s.check("bytes/mode", "the edit succeeds", res.ok, res.error.slice(0, 300))
    s.check("bytes/mode", "the 0755 mode SURVIVES the edit", before === after, `before=${before.toString(8)} after=${after.toString(8)}`)
  }

  // ── 5 · a file with NO trailing newline keeps not having one ─────────────
  {
    await resetAndIndex()
    const target = path.join(SRC, "notrail.ts")
    await writeAndIndex("src/notrail.ts", "export function notrail(x: number): number {\n  return x + 1\n}")
    const res = await edit({ mode: "update", symbolName: "notrail", newContent: "export function notrail(x: number): number {\n  return x + 4\n}", format: false })
    const after = readFileSync(target, "utf8")
    s.check("bytes/no-trailing-newline", "the edit succeeds", res.ok, res.error.slice(0, 300))
    s.check("bytes/no-trailing-newline", "no trailing newline was ADDED", !after.endsWith("\n"), JSON.stringify(after.slice(-30)))
  }

  // ── 6 · a successful edit leaves NO temp file and NO stray artifact ──────
  {
    await resetAndIndex()
    const before = treeHashes()
    const res = await edit({ mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 77\n}", format: false })
    const after = treeHashes()
    const d = diff(before, after)
    s.check("bytes/no-artifacts", "the edit succeeds", res.ok, res.error.slice(0, 300))
    s.check("bytes/no-artifacts", "exactly ONE file changed and nothing appeared", d.changed.length === 1 && d.added.length === 0 && d.removed.length === 0, JSON.stringify(d))
    const stray = Object.keys(after).filter((k) => k.includes(".bb-edit-"))
    s.check("bytes/no-artifacts", "no .bb-edit-* temp file survived", stray.length === 0, stray.join(","))
    s.check("bytes/no-artifacts", "that one changed file is src/a.ts", d.changed[0] === "src/a.ts", JSON.stringify(d.changed))
  }

  // ── 7 · an edit inside a DIRECTORY made unwritable still leaves the file intact ──
  // (A read-only FILE is not a refusal case: the commit writes a temp and renames
  // over the target, and POSIX permits that in a writable directory — measured, so
  // asserting a refusal there would be asserting against the filesystem. An
  // unwritable DIRECTORY is the case that genuinely cannot land the write, and the
  // property under test is that the engine does not then claim a rollback of a file
  // it never wrote.)
  {
    await resetAndIndex()
    const dir = path.join(SRC, "rodir")
    mkdirSync(dir, { recursive: true })
    await writeAndIndex("src/rodir/ro.ts", "export function roFn(x: number): number {\n  return x + 1\n}\n")
    const target = path.join(dir, "ro.ts")
    const before = readFileSync(target)
    chmodSync(dir, 0o555)
    const res = await edit({ mode: "update", symbolName: "roFn", newContent: "export function roFn(x: number): number {\n  return x + 8\n}", format: false })
    chmodSync(dir, 0o755)
    const after = readFileSync(target)
    s.check("bytes/unwritable-dir", "the write cannot land and the call is refused", !res.ok, res.error.slice(0, 300))
    s.check("bytes/unwritable-dir", "the file is byte-identical afterwards", Buffer.compare(before, after) === 0, `equal=${Buffer.compare(before, after) === 0}`)
    s.check("bytes/unwritable-dir", "no false 'ROLLBACK INCOMPLETE' alarm for a file it never wrote", !/ROLLBACK INCOMPLETE/.test(res.error) || (res.json?.envelope?.committed ?? 0) > 0, res.error.slice(0, 300))
    s.check("bytes/unwritable-dir", "no .bb-edit-* temp file leaked", readdirSync(dir).filter((f) => f.includes(".bb-edit-")).length === 0, readdirSync(dir).join(","))
  }

  process.exit(s.verdict())
})()
