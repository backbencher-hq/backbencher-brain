import { execFileSync } from "node:child_process"
const U = "<corpus-root>/bb_tests/repositories/julia"
const show = (p: string) => execFileSync("git", ["-C", U, "show", "HEAD:" + p], { encoding: "utf8", maxBuffer: 64 << 20 })
// character-scan helpers (no regex literals)
function quotedNames(text: string, prefix: string): string[] {
  const out: string[] = []
  let i = 0
  while (true) {
    const at = text.indexOf(prefix, i)
    if (at < 0) break
    let j = at + prefix.length
    // skip whitespace
    while (j < text.length && (text[j] === " " || text[j] === "\t")) j++
    if (text[j] === '"') {
      const end = text.indexOf('"', j + 1)
      if (end > j) { const name = text.slice(j + 1, end); if (name.length && /^[A-Za-z_][A-Za-z0-9_!]*$/.test(name)) out.push(name); i = end + 1; continue }
    }
    i = at + prefix.length
  }
  return out
}
function bootComments(text: string): string[] {
  const out: string[] = []
  for (const line of text.split("\n")) {
    const t = line.trim()
    if (!t.startsWith("#")) continue
    let r = t.replace(/^#+\s*/, "")
    for (const kw of ["mutable struct ", "abstract type ", "primitive type ", "struct ", "const "]) {
      if (r.startsWith(kw)) { let n = r.slice(kw.length).trim(); let k = 0; while (k < n.length && /[A-Za-z0-9_!]/.test(n[k]!)) k++; if (k) out.push(n.slice(0, k)); break }
    }
  }
  return out
}
// builtin_proto.h: lines  XX(cname,"jlname")  -> jlname
function protoNames(text: string): string[] {
  const out: string[] = []
  for (const line of text.split("\n")) {
    const t = line.trim()
    if (!t.startsWith("XX(")) continue
    const q1 = t.indexOf('"'); if (q1 < 0) continue
    const q2 = t.indexOf('"', q1 + 1); if (q2 < 0) continue
    const name = t.slice(q1 + 1, q2)
    if (name.length) out.push(name)
  }
  return out
}
// intrinsics.h: ADD_I(name, n) / ALIAS(name, alias) / ADD_HIDDEN(name, n)
function intrinsicNames(text: string): string[] {
  const out: string[] = []
  for (const line of text.split("\n")) {
    const t = line.trim()
    for (const pre of ["ADD_I(", "ALIAS(", "ADD_HIDDEN("]) {
      if (t.startsWith(pre)) { let n = t.slice(pre.length); let k = 0; while (k < n.length && /[A-Za-z0-9_!]/.test(n[k]!)) k++; if (k) out.push(n.slice(0, k)); break }
    }
  }
  return out
}
const boot = bootComments(show("base/boot.jl"))
const builtins = quotedNames(show("src/builtins.c"), "add_builtin(")
const proto = protoNames(show("src/builtin_proto.h"))
const intr = intrinsicNames(show("src/intrinsics.h"))
const jltypes = quotedNames(show("src/jltypes.c"), "jl_symbol(")
const vocab = new Map<string, string>()
for (const n of boot) if (!vocab.has(n)) vocab.set(n, "boot.jl-commented")
for (const n of builtins) if (!vocab.has(n)) vocab.set(n, "builtins.c:add_builtin")
for (const n of proto) if (!vocab.has(n)) vocab.set(n, "builtin_proto.h:JL_BUILTIN_FUNCTIONS")
for (const n of intr) if (!vocab.has(n)) vocab.set(n, "intrinsics.h:INTRINSICS")
for (const n of jltypes) if (!vocab.has(n)) vocab.set(n, "jltypes.c:jl_symbol")
console.log("boot", boot.length, "builtins", builtins.length, "proto", proto.length, "intr", intr.length, "jltypes", jltypes.length, "vocab", vocab.size)
import fs from "node:fs"
fs.writeFileSync("validation/second-lanes/julia/_tmp-rvocab.json", JSON.stringify({ commit: "6391263", files: ["base/boot.jl", "src/builtins.c", "src/builtin_proto.h", "src/intrinsics.h", "src/jltypes.c"], sources: Object.fromEntries(vocab), counts: { boot: boot.length, builtins: builtins.length, proto: proto.length, intr: intr.length, jltypes: jltypes.length } }, null, 1))
