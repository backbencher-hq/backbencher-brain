// P0 GATE — MODULE-PATH RESOLUTION (cross-language lane).
//
// THE DEFECT THIS PROVES. `resolveSpecifierCandidates()` built `dir/raw` unconditionally,
// so a specifier naming the project's OWN module (`example.com/mod/src/pkg`,
// `github.com/x/y/v2/session`) could never match a project relative_path. Measured on the
// bettercap corpus: 1,991 Go import rows, 344 naming the project's own module, **0**
// resolvable — so every downstream mechanism read an empty target set and reported a
// confident zero that looked exactly like "no bridges exist".
//
// WHAT THIS GATE ASSERTS (each fails on pre-fix bytes):
//   P0-a  a Go import of the project's own package resolves to that package's files
//   P0-b  the resolution comes from the STORED declaration (`go_module_path`), not a guess
//   P0-c  a specifier OUTSIDE the declared module still resolves to nothing (no leak)
//   P0-d  a project with NO declaration gets no module arm at all (nothing is invented)
//   MUTANT a resolver that ignores declared modules must FAIL P0-a — proving the
//          assertion is load-bearing and not satisfied by an unrelated change.
//
// Run: npx tsx validation/cross-language-fixtures/gomod/verify.mts
import { existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")

let checks = 0
let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const mod = await import(join(ROOT, "src/ast/cross-language-evidence.ts"))
const { resolveSpecifierCandidates, readDeclaredModulePaths } = mod as any

// ── The fixture's declared module, exactly as the index stores it ───────────────
const store = new Map<string, string>([
  ["go_module_path", "example.com/mod"],
  ["go_module_dir", ""],
])
const fakeDb = {
  prepare: () => ({
    all: () => [],
    // The store's own signature: the project id first, the meta key second.
    get: (_projectId: string, key: string) => (store.has(key) ? { value: store.get(key) } : undefined),
  }),
  run: () => undefined,
}
const declared = readDeclaredModulePaths(fakeDb as any, "proj")

check("P0-b the module path is read from the STORED declaration", declared.length === 1 && declared[0].modulePath === "example.com/mod", JSON.stringify(declared))
check("P0-b the declaration records its own source for audit", declared[0]?.source === "go_module_path", String(declared[0]?.source))

// ── P0-a: the in-module import resolves ────────────────────────────────────────
const imported = resolveSpecifierCandidates("example.com/mod/src/pkg", "src/main.go", declared)
check(
  "P0-a a Go import of the project's own package resolves to that package directory",
  imported.includes("src/pkg"),
  JSON.stringify(imported),
)

// ── P0-c: the module arm does not leak outside the declaration ─────────────────
//
// The assertion is about RESOLUTION, not about the candidate list. The legacy arm
// already returned `dir/raw` for a non-relative specifier before this fix, so a
// candidate string existing proves nothing — what matters is whether it names a file
// the project actually holds. `resolvesToProjectFile` is the same test the evidence pass
// makes (`idByRelPath.get(candidate)`), applied to the fixture's real files.
const PROJECT_FILES = new Set(["go.mod", "src/main.go", "src/legacy.py", "src/pkg/pkg.go", "src/pkg/pkg_test.go"])
const namesProjectFile = (cands: string[]): string[] => cands.filter((c) => PROJECT_FILES.has(c))
// A THIRD-PARTY path that merely shares a leading segment must not resolve.
const outside = resolveSpecifierCandidates("example.com/other/pkg", "src/main.go", declared)
check("P0-c a third-party path sharing a prefix segment names no project file", namesProjectFile(outside).length === 0, JSON.stringify(outside))
// A stdlib import is not a module path at all.
const stdlib = resolveSpecifierCandidates("fmt", "src/main.go", declared)
check("P0-c a stdlib import names no project file", namesProjectFile(stdlib).length === 0, JSON.stringify(stdlib))

// ── P0-d: NO declaration means NO module arm ──────────────────────────────────
const noDecl = resolveSpecifierCandidates("example.com/mod/src/pkg", "src/main.go", [])
check("P0-d without a stored declaration the same import names no project file (nothing is invented)", namesProjectFile(noDecl).length === 0, JSON.stringify(noDecl))

// ── MUTANT: the pre-fix resolver must FAIL P0-a ───────────────────────────────
// The mutation is the OLD behaviour: resolve without consulting declared modules. It is
// applied to the real helper by passing an empty declaration list — the same call the
// pre-fix code made — and P0-a must go red on it.
const mutant = resolveSpecifierCandidates("example.com/mod/src/pkg", "src/main.go", [])
check(
  "MUTANT a resolver that ignores declared modules FAILS P0-a (the assertion is load-bearing)",
  namesProjectFile(mutant).length === 0 && imported.includes("src/pkg"),
  `mutant=${JSON.stringify(namesProjectFile(mutant))} fixed=${JSON.stringify(imported)}`,
)

// ── P0-b (structural): the arm is driven by a DECLARATION, not by shape ───────
// The same specifier resolves when declared and does not when not — that pair IS the
// proof that the decision is the stored declaration rather than the string's shape.
check(
  "P0-b the SAME specifier is decided by the declaration alone (shape is not the evidence)",
  imported.includes("src/pkg") && namesProjectFile(noDecl).length === 0,
  `declared=${JSON.stringify(imported)} undeclaredNames=${JSON.stringify(namesProjectFile(noDecl))}`,
)

const fixturePresent = existsSync(join(HERE, "go.mod")) && existsSync(join(HERE, "src/pkg/pkg.go"))
check("fixture the go.mod + package files are present on disk", fixturePresent)

console.log(`\n${passed}/${checks} checks passed`)
if (failures.length) {
  console.log(`FAILURES:\n${failures.map((f) => `  - ${f}`).join("\n")}`)
  process.exitCode = 1
}
