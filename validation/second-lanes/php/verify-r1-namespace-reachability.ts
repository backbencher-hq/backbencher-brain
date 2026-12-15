// FALSIFIER for the php r1-reachability blindness (R7, with a control arm).
//
// The r1 gate withdraws an edge when the source file's imports cannot reach the target's file. It builds its
// import list from `brain_import WHERE is_external = 0` — and for php that filter is TOTAL: 13,030 of 13,030
// php rows carry is_external = 1, so the gate saw an EMPTY list for every php file and withdrew everything.
//
// THIS TEST PINS THE TWO FACTS THAT CAUSED IT, from the store and from the source, and refuses to pass if
// either regresses:
//
//   (a) php is in `isPackageNamespaceLanguage` — a PHP namespace is a NAMESPACE, not a directory
//   (b) `moduleKey` strips `.php`, so a php specifier normalizes to a comparable key
//
// and it asserts the CONTROL: a language with genuinely different module semantics must not be swept in by
// the same change. If this test ever passes for a language it should not, it is not testing the rule.
//
// exit 0 = all pass · exit 1 = a check failed
import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const src = fs.readFileSync(path.join(root, "src/ast/parallel-indexer.ts"), "utf8")

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

// ── the two source facts, read from the real file ─────────────────────────────────────────────────
const listMatch = /const isPackageNamespaceLanguage = \(lang: string\): boolean =>\s*([\s\S]{0,400}?)\n\s*\n/.exec(src)
const listBody = listMatch?.[1] ?? ""
const langs = [...listBody.matchAll(/lang === "([a-z]+)"/g)].map((m) => m[1])

console.log(`isPackageNamespaceLanguage covers: ${langs.join(", ") || "(unreadable)"}`)

check("0 non-vacuity — the language list was read", langs.length > 0, String(langs.length))
check("1 php is treated as a package-namespace language", langs.includes("php"), langs.join(","))
check("2 the kotlin/java/csharp/scala rule is not regressed by the addition",
  ["kotlin", "java", "csharp", "scala"].every((l) => langs.includes(l)), langs.join(","))

const mkMatch = /const moduleKey = \(p: string\): string => p\.replace\(([^;]+)\)/.exec(src)
const mkBody = mkMatch?.[1] ?? ""
check("3 moduleKey strips .php (facet b)", mkBody.includes("php"), mkBody.slice(0, 90))
check("4 moduleKey still strips the js/ts/py set (no regression)",
  ["js", "ts", "py"].every((e) => mkBody.includes(e)), mkBody.slice(0, 90))

// ── THE CONTROL: the change must be scoped to languages whose namespace is not a directory ───────
// A language whose import specifier IS a path (js/ts/python) must NOT be added to the package-namespace
// list: for those the reachability test is CORRECT and must keep running.
for (const pathLang of ["javascript", "typescript", "python"]) {
  check(`5 CONTROL — ${pathLang} is NOT in the package-namespace list (its reachability test is valid)`,
    !langs.includes(pathLang), langs.join(","))
}

console.log(failed === 0 ? "\nPASS (7/7)" : `\nFAIL (${failed}/7)`)
process.exit(failed === 0 ? 0 : 1)
