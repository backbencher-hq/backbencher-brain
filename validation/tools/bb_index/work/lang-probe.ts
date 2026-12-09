// IDX-LANG: does every advertised language actually PARSE, and is an unsupported one
// DECLARED rather than silently producing zero symbols?
//
// The failure this exists to catch is the quiet one: an extension the discovery walk
// accepts but no analyzer handles yields a file row with ZERO symbols — the file looks
// indexed and answers nothing. So each language is asserted on three independent
// facts: the FILE is stored, the SYMBOLS are stored (>= the expected count, measured
// in the DB, never inferred from the answer prose), and the file's `language` column
// names the language rather than "unknown"/binary.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { findDb, fingerprint } from "./state"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-lang"
const FIX = LANE + "/fixtures/lang"

let checks = 0, failed = 0
const fails: string[] = []
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) { failed++; fails.push(`${l} — ${d}`) } }
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })

// Each fixture declares a distinct, countable set of named declarations. The
// EXPECTED array is what must appear as stored symbol NAMES — not just a count, so a
// parser that stores the wrong thing cannot pass by producing the right number.
const LANGS: Array<{ lang: string; file: string; src: string; expect: string[] }> = [
  { lang: "typescript", file: "a.ts", expect: ["tsFunc", "TsClass", "tsMethod"], src: `export function tsFunc(x: number): number {\n  return x + 1\n}\n\nexport class TsClass {\n  tsMethod(): number {\n    return tsFunc(1)\n  }\n}\n` },
  { lang: "tsx", file: "a.tsx", expect: ["TsxComponent", "useThing"], src: `import React from "react"\n\nexport function useThing(): number {\n  return 1\n}\n\nexport function TsxComponent(): JSX.Element {\n  const n = useThing()\n  return <div>{n}</div>\n}\n` },
  { lang: "python", file: "a.py", expect: ["py_func", "PyClass", "py_method"], src: `def py_func(x):\n    return x + 1\n\n\nclass PyClass:\n    def py_method(self):\n        return py_func(1)\n` },
  { lang: "go", file: "a.go", expect: ["GoFunc", "GoStruct", "GoMethod"], src: `package main\n\nfunc GoFunc(x int) int {\n\treturn x + 1\n}\n\ntype GoStruct struct {\n\tN int\n}\n\nfunc (g GoStruct) GoMethod() int {\n\treturn GoFunc(g.N)\n}\n` },
  { lang: "rust", file: "a.rs", expect: ["rust_func", "RustStruct", "rust_method"], src: `pub fn rust_func(x: i32) -> i32 {\n    x + 1\n}\n\npub struct RustStruct {\n    pub n: i32,\n}\n\nimpl RustStruct {\n    pub fn rust_method(&self) -> i32 {\n        rust_func(self.n)\n    }\n}\n` },
  { lang: "ruby", file: "a.rb", expect: ["ruby_func", "RubyClass", "ruby_method"], src: `def ruby_func(x)\n  x + 1\nend\n\nclass RubyClass\n  def ruby_method\n    ruby_func(1)\n  end\nend\n` },
  { lang: "java", file: "A.java", expect: ["JavaClass", "javaMethod", "javaStatic"], src: `public class JavaClass {\n    public int javaMethod(int x) {\n        return javaStatic(x) + 1;\n    }\n    public static int javaStatic(int x) {\n        return x * 2;\n    }\n}\n` },
  { lang: "c", file: "a.c", expect: ["c_func", "CStruct"], src: `struct CStruct {\n    int n;\n};\n\nint c_func(int x) {\n    return x + 1;\n}\n` },
  { lang: "cpp", file: "a.cpp", expect: ["CppClass", "cppMethod"], src: `class CppClass {\npublic:\n    int cppMethod(int x) {\n        return x + 1;\n    }\n};\n` },
  { lang: "dart", file: "a.dart", expect: ["dartFunc", "DartClass", "dartMethod"], src: `int dartFunc(int x) {\n  return x + 1;\n}\n\nclass DartClass {\n  int dartMethod() {\n    return dartFunc(1);\n  }\n}\n` },
  { lang: "kotlin", file: "a.kt", expect: ["kotlinFunc", "KotlinClass"], src: `fun kotlinFunc(x: Int): Int {\n    return x + 1\n}\n\nclass KotlinClass {\n    fun kotlinMethod(): Int = kotlinFunc(1)\n}\n` },
  { lang: "csharp", file: "A.cs", expect: ["CsClass", "CsMethod"], src: `public class CsClass {\n    public int CsMethod(int x) {\n        return x + 1;\n    }\n}\n` },
]

const main = async () => {
  if (existsSync(FIX)) rmSync(FIX, { recursive: true })
  mkdirSync(FIX, { recursive: true })
  for (const l of LANGS) writeFileSync(path.join(FIX, l.file), l.src)
  // An extension that is deliberately NOT a language this indexer parses, to prove
  // an unsupported file is DECLINED rather than silently yielding zero symbols.
  writeFileSync(path.join(FIX, "weird.zzz"), "this is not code in any known language @@@\n")
  writeFileSync(path.join(FIX, "README.md"), "# fixture\n\nA markdown file: the indexer treats it as a structural asset, not source.\n")

  execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env(), encoding: "utf8", timeout: 600000, maxBuffer: 1 << 26 })
  const db = findDb(DATA)!
  const d = new Database(db, { readonly: true })
  const fileRows = d.prepare(`SELECT relative_path, language FROM brain_file`).all() as any[]
  const symbolsOf = (rel: string) => d.prepare(`SELECT s.name FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.relative_path = ?`).all(rel) as any[]
  const byPath = new Map(fileRows.map((r) => [r.relative_path, r.language]))

  console.log(`stored files: ${fileRows.length} (${fileRows.map((r) => r.relative_path + ":" + r.language).join(", ")})`)
  for (const l of LANGS) {
    const names = symbolsOf(l.file).map((r) => r.name)
    const stored = byPath.get(l.file)
    check(`${l.lang}: file is STORED`, stored !== undefined, `language column=${stored}`)
    check(`${l.lang}: language column names the language (not unknown/binary)`, stored === l.lang, `got ${stored}`)
    check(`${l.lang}: symbols are STORED, not an empty file row`, names.length > 0, `symbols=${JSON.stringify(names)}`)
    const missing = l.expect.filter((e) => !names.some((n: string) => n === e || n.endsWith("." + e) || n.includes(e)))
    check(`${l.lang}: every named declaration is present (${l.expect.join(", ")})`, missing.length === 0, `missing=${JSON.stringify(missing)} got=${JSON.stringify(names)}`)
  }

  console.log("\n=== unsupported language must be DECLINED, not silently empty ===")
  const zzzStored = byPath.get("weird.zzz")
  check("an unsupported extension is NOT stored as a source file", zzzStored === undefined, `stored as ${zzzStored}`)
  // The honest declaration is at the REPORT level: the file is not silently counted
  // as indexed-with-zero-symbols, because it never becomes a brain_file row at all.
  const mdStored = byPath.get("README.md")
  console.log(`  README.md stored as: ${mdStored ?? "(not stored)"}`)

  console.log("\n=== a DECLINED file is reported by the tool, not silently dropped ===")
  const callR = (() => {
    writeFileSync(path.join(FIX, "late.zzz"), "still not code\n")
    try { return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify({ path: "late.zzz", mode: "file" })], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 }) }
    catch (e: any) { return String(e.stdout ?? "") + String(e.stderr ?? "") }
  })()
  let j: any = null; const L = callR.split("\n"); for (let i = 0; i < L.length; i++) if (L[i].trim() === "{") { try { j = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  console.log("  answer:", JSON.stringify(j))
  check("naming an unsupported file answers DECLINED, not indexed:1", j?.declined === 1 && j?.indexed === 0, JSON.stringify({ d: j?.declined, i: j?.indexed }))
  check("the declined answer is a no-op with a reason that says the file holds nothing extractable", j?.outcome === "no-op" && /hold nothing the indexer extracts/.test(String(j?.reason)), JSON.stringify({ o: j?.outcome, r: j?.reason }))

  d.close()
  const finalState = fingerprint(db)
  console.log(`\nfinal: files=${finalState.tables["brain_file"].rows} symbols=${finalState.tables["brain_symbol"].rows} relationships=${finalState.tables["brain_relationship"].rows}`)
  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
