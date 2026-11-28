/**
 * CLAIM CENSUS — price RUST-D32's three resolution claims against the ARBITER'S OWN CHECKS.
 *
 * ## What it answers, and why it is not the gate again
 *
 * A claim is only worth anything if the thing it states is CHECKED by evidence the analyzer does not
 * own. `incoming-gate.ts` proves that at corpus scale (0 refuted, 0 unverifiable on the cap-400 arm),
 * but a corpus run cannot say WHICH claim classes fired, and a class that silently stopped firing
 * would read the same as a class whose evidence happened to be plentiful. So this instrument builds a
 * small project on disk, runs the REAL analyzer over it (`ASTEngine.parseFile` with `projectRoot`, the
 * production entry), and then re-checks every emitted claim with the ARBITER'S OWN verifiers
 * (`script/m14/incoming-rule.ts`):
 *
 *   · `importedName`      -> `verifyImportedNameClaim` against an evidence map built from the RUN'S
 *                            OWN import edges (`metadata.importedBindings`), exactly as the gate
 *                            builds it — not from the claim's word;
 *   · `packageScope`      -> `verifyPackageScopeClaim` against the dependency set read from the
 *                            project's `Cargo.toml` by the SERVED TOML GRAMMAR (a second reader, not
 *                            the analyzer's own tokenizer);
 *   · `languageNamespace` -> `classifyEdge` with an empty declaration table, which is the state the
 *                            arbiter reads the claim in (decls === 0) and the state the claim is
 *                            FORBIDDEN from displacing (a project declaration wins).
 *
 * ## The controls (a probe that cannot fail is not a measurement)
 *
 *   C1 a claim class that fires ZERO times fails the run — a census that measures nothing must not
 *      print a clean line;
 *   C2 a claim the arbiter REFUTES or cannot verify fails the run;
 *   C3 the decoys must be absent: a METHOD call's leaf (`x.method()`) is a member, not a name any
 *      `use` binds, so no `calls` row may carry `importedName`; and no claim may cite a dependency
 *      the manifest does not declare;
 *   C4 the prelude/builtin claims must be STATED as strict-absent (a claim that could displace a
 *      project declaration is the cpp lane's measured 12,883-decoy failure).
 *
 * Run: npx tsx validation/m14/fixtures/rust/claim-census.mts
 * Exit: 0 every claim verified and every control passed · 1 otherwise.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { ASTEngine, getParser } from "../../../../src/ast/engine"
import {
  classifyEdge,
  verifyImportedNameClaim,
  verifyPackageScopeClaim,
  type ProjectFacts,
} from "../../../../script/m14/incoming-rule"

const CARGO_TOML = `[package]
name = "claim-census"
version = "0.1.0"

[dependencies]
anyhow.workspace = true
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
tracing = "0.1"

[dev-dependencies.insta]
version = "1"

[target.'cfg(windows)'.dependencies]
windows-sys = "0.52"
`

// The subject: every claim class, plus the decoys that must stay silent.
const LIB_RS = `use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use std::fmt;
use tokio::sync::oneshot;
use tracing::instrument;

pub mod util;

// THE INLINE-MODULE MOUNT (2026-11-27): a super-rooted path written inside an inline module
// resolves against THIS file's module plus the modules that enclose it — src/util.rs here, which the
// project admits, so the row carries an importProjectFile claim instead of sitting unresolved.
// 173 sites over the admitted population have this shape (super-rooted imports inside mod tests).
mod nested {
    use super::util::helper;

    pub fn call() -> usize {
        helper()
    }
}

// A DEPENDENCY DECLARED BY A DOTTED KEY (anyhow.workspace = true) — the spelling every workspace
// member uses, and the one BOTH readers missed until 2026-11-27 (the analyzer recorded the dotted
// spelling as a crate name; the manifest check recorded nothing, so the claim would have been
// REFUTED). One dotted, one sub-table and one target-section dependency are exercised below.
#[derive(Serialize)]
pub struct Report {
    payload: Value,
}

#[tokio::main]
pub async fn main_loop(input: &str) -> Result<()> {
    let _ = serde_json::to_string(input).unwrap_or_default();
    let _ = util::helper();
    let _n = input.len();
    Ok(())
}

#[instrument]
pub fn recorded(items: Vec<u8>) -> usize {
    items.len()
}

// The two dependency SHAPES the readers used to miss, exercised so the census proves them instead of
// asserting them: a SUB-TABLE ([dev-dependencies.insta]) and a TARGET section
// ([target.'cfg(windows)'.dependencies]). Each call below is a written path whose ROOT is the
// declared dependency, so each carries a packageScope claim the arbiter must confirm.
pub fn snapshot_settings() -> usize {
    let _ = insta::Settings::clone_current();
    windows_sys::Win32::Foundation::GetLastError() as usize
}

// THE SYSTEM-ROOT CLAIM (RUST-D47): the source SPELLED the origin. \`std\`/\`core\`/\`alloc\` cannot be
// shadowed by a crate, so the leaf names a symbol of the language library — a fact the COMPILER
// checks. \`fmt\` below is a local name this file binds to \`std::fmt\`, i.e. the same statement with
// the import as its evidence.
pub struct Envelope {
    pub fields: std::collections::HashMap<String, String>,
}

pub fn describe(f: &fmt::Formatter<'_>, v: std::sync::Arc<u8>) -> Result<()> {
    let _ = (f, v);
    Ok(())
}

// THE MODULE-ALIAS PACKAGE CLAIM (RUST-D46): \`oneshot\` is bound by this file's own \`use\` to
// \`tokio::sync::oneshot\`, so the member statement is about the DECLARED DEPENDENCY \`tokio\` — the
// manifest is the check.
pub fn notify(s: oneshot::Sender<u8>) {
    drop(s)
}

// THE DECOY: a LOCAL module of this file. The name is not a dependency, not a system crate and not
// an import, so nothing may be claimed about it.
pub mod mymod {
    pub struct Thing;
}

pub fn local(t: mymod::Thing) -> mymod::Thing {
    t
}
`

const UTIL_RS = `pub fn helper() -> usize {
    0
}
`

/** The dependency set, read from the manifest by the SERVED TOML GRAMMAR (a second reader).
 *
 * CORRECTED 2026-11-27 with the reader it checks: a DOTTED key inside a dependency section
 * (`anyhow.workspace = true`) declares its FIRST segment, and a dependency SUB-TABLE
 * (`[dev-dependencies.insta]`) declares the section's next segment — the two shapes the first
 * version of this walker (and the analyzer's own reader) recorded as `anyhow.workspace` and as
 * nothing at all. Both readers now derive the same names from the grammar's nodes, so a
 * `packageScope` claim on a workspace-inherited dependency is VERIFIED instead of refuted.
 */
async function manifestDependencies(tomlText: string): Promise<Set<string>> {
  const out = new Set<string>()
  const tree = await (await getParser("toml")).parse(tomlText)
  const DEP_SECTIONS = ["dependencies", "dev-dependencies", "build-dependencies"]
  const segsOf = (n: any): string[] => {
    const t = String(n?.type ?? "")
    if (t === "bare_key" || t === "quoted_key") return [String(n.text).replace(/^["']|["']$/g, "")]
    if (t === "dotted_key") {
      const acc: string[] = []
      for (let i = 0; i < n.namedChildCount; i++) for (const s of segsOf(n.namedChild(i))) acc.push(s)
      return acc
    }
    return []
  }
  const sectionRule = (segs: string[]): { byKey: boolean; name: string | null } => {
    if (segs.length === 0 || segs.includes("workspace")) return { byKey: false, name: null }
    for (let i = 0; i < segs.length; i++) {
      if (!DEP_SECTIONS.includes(segs[i])) continue
      const rest = segs.slice(i + 1)
      return rest.length === 0 ? { byKey: true, name: null } : { byKey: false, name: rest[0] }
    }
    return { byKey: false, name: null }
  }
  const walk = (n: any, table: string, byKey: boolean): void => {
    const t = String(n?.type ?? "")
    if (t === "table" || t === "table_array_element") {
      let headerNode: any = null
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        const ct = String(c?.type ?? "")
        if (ct === "bare_key" || ct === "dotted_key" || ct === "quoted_key") { headerNode = c; break }
      }
      const segs = headerNode === null ? [] : segsOf(headerNode)
      const rule = sectionRule(segs)
      if (rule.name !== null) out.add(rule.name)
      for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), segs.join("."), rule.byKey)
      return
    }
    if (t === "pair" && byKey) {
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        const ct = String(c?.type ?? "")
        if (ct === "bare_key" || ct === "dotted_key" || ct === "quoted_key") {
          const segs = segsOf(c)
          if (segs.length > 0) out.add(segs[0])
          break
        }
      }
      return
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), table, byKey)
  }
  walk(tree.rootNode, "", false)
  return out
}

const main = async (): Promise<void> => {
  const dir = mkdtempSync(path.join(tmpdir(), "rust-claim-census-"))
  const srcDir = path.join(dir, "src")
  mkdirSync(srcDir)
  writeFileSync(path.join(dir, "Cargo.toml"), CARGO_TOML)
  writeFileSync(path.join(srcDir, "lib.rs"), LIB_RS)
  writeFileSync(path.join(srcDir, "util.rs"), UTIL_RS)

  const res: any = await ASTEngine.parseFile(path.join(srcDir, "lib.rs"), LIB_RS, { projectRoot: dir } as any)
  const rels: any[] = res.relationships ?? []
  const deps = await manifestDependencies(CARGO_TOML)

  // THE EVIDENCE MAP THE GATE BUILDS — from the run's own import edges, keyed as the arbiter keys it.
  const importsByFile = new Map<string, Map<string, Set<string>>>()
  const bySpec = new Map<string, Set<string>>()
  for (const rel of rels) {
    if (String(rel.type) !== "imports") continue
    const md: any = rel.metadata ?? {}
    const tgt = String(rel.target ?? "")
    const itemMatch = tgt.lastIndexOf(":")
    const tgtItem = itemMatch > 0 && itemMatch < tgt.length - 1 ? tgt.slice(itemMatch + 1) : ""
    const specKey = typeof md.module === "string" && md.module.length > 0 ? md.module : (itemMatch > 0 ? tgt.slice(0, itemMatch) : tgt)
    let set = bySpec.get(specKey)
    if (!set) bySpec.set(specKey, (set = new Set()))
    for (const nm of Array.isArray(md.importedBindings) ? md.importedBindings : []) if (typeof nm === "string" && nm.length > 0) set.add(nm)
    if (tgtItem.length > 0 && tgtItem !== "*") set.add(tgtItem)
  }
  importsByFile.set(path.join(srcDir, "lib.rs"), bySpec)
  const facts: ProjectFacts = {
    packages: new Set<string>(),
    files: new Set<string>(["src/lib.rs", "src/util.rs"]),
    sdkLib: false,
    packageDependencies: deps,
    importsByFile,
  }

  const counts = { importedName: 0, packageScope: 0, namespacePrelude: 0, namespaceBuiltin: 0, namespaceStdPath: 0 }
  const failures: string[] = []
  const emptyDecls = new Map<string, number>()
  const emptyKinds = new Map<string, Set<string>>()

  for (const rel of rels) {
    const md: any = rel.metadata ?? {}
    const tgt = String(rel.target ?? "")
    const label = String(rel.type ?? "")
    if (md.importedName) {
      counts.importedName++
      const claim = { specifier: String(md.importedName.specifier ?? ""), name: String(md.importedName.name ?? "") }
      const outcome = verifyImportedNameClaim(claim, tgt, facts, path.join(srcDir, "lib.rs"))
      if (outcome !== "bindingVerified") failures.push(`importedName ${label} ${rel.source} -> ${tgt} (specifier ${claim.specifier}) read ${outcome}`)
      if (label === "calls" && /\./.test(String(md.qualified ?? ""))) failures.push(`C3: a METHOD call (${md.qualified}) carried an importedName claim`)
    }
    if (md.packageScope) {
      counts.packageScope++
      const pkg = String(md.packageScope.package ?? "")
      if (!deps.has(pkg)) failures.push(`C3: packageScope cited "${pkg}", which the manifest does not declare (declared: ${[...deps].join(", ")})`)
      const outcome = verifyPackageScopeClaim(facts, pkg, path.join(srcDir, "lib.rs"))
      if (outcome !== "externalVerified") failures.push(`packageScope ${label} ${rel.source} -> ${tgt} (package ${pkg}) read ${outcome}`)
    }
    if (Array.isArray(md.languageNamespace)) {
      if (md.languageClaimSet === "rust-std-prelude") counts.namespacePrelude++
      else if (md.languageClaimSet === "rust-std-path") {
        counts.namespaceStdPath++
        // C6 — THE CLAIM'S OWN EVIDENCE FIELD. A `rust-std-path` claim must state the SYSTEM root it
        // read; anything else is a claim about a name space that does not exist.
        const written = String(md.languageNamespaceWrittenRoot ?? "")
        if (!["std", "core", "alloc"].includes(written)) failures.push(`C6: rust-std-path claim ${label} -> ${tgt} states written root "${written}", which is not a system crate`)
      } else counts.namespaceBuiltin++
      if (md.languageNamespacePolicy !== "strict-absent") failures.push(`C4: namespace claim ${label} -> ${tgt} is not strict-absent`)
      const claim = {
        kind: "namespace" as const,
        roots: (md.languageNamespace as unknown[]).map((x) => String(x)),
        strictAbsent: true,
      }
      const out = classifyEdge(emptyDecls, emptyKinds, tgt, claim, facts, false, undefined, undefined, path.join(srcDir, "lib.rs"))
      if (out.outcome !== "externalVerified") failures.push(`namespace ${label} ${rel.source} -> ${tgt} read ${out.outcome}`)
    }
  }

  // C5 — THE INLINE-MODULE MOUNT (2026-11-27). A super-rooted import written inside an inline
  // module resolves against this file's module plus the modules that enclose it, and the row must
  // carry that FILE as its claim. Without this control the arithmetic could regress to "refuse every
  // nested super" (the state it was in, 173 measured sites unclaimed) and the census would stay
  // green, because a file claim is not one of the four classes counted above.
  {
    const nestedSuper = rels.find((r: any) =>
      String(r.type) === "imports" && String(r.source) === "nested" &&
      String((r.metadata as any)?.module ?? "").startsWith("super::"))
    const claimed = String((nestedSuper?.metadata as any)?.importProjectFile ?? "")
    if (!nestedSuper) failures.push("C5: no super-rooted import row from inside `mod nested` — the inline-module mount measured nothing")
    else if (claimed !== "src/util.rs") failures.push(`C5: the inline-module super claim read "${claimed}" instead of src/util.rs`)
  }

  // C7 — THE LOCAL-MODULE DECOY (RUST-D47). `mymod` is a module THIS FILE declares, so a path
  // rooted at it names this project and no claim may say otherwise — not a system-crate claim (the
  // root is not std/core/alloc), not a package claim (the manifest never heard of it) and not an
  // import claim (`use` binds nothing here). A rule that claims by "looks like a namespace" instead
  // of by "the source spelled a system root" fails this arm.
  {
    const localRows = rels.filter((r: any) => /^mymod::|\bmymod::/.test(String((r.metadata as any)?.languageNamespaceWrittenRoot ?? "")) ||
      String((r.target as string) ?? "").includes("::mymod"))
    void localRows
    const thingRows = rels.filter((r: any) => String(r.target ?? "") === "Thing" || String(r.target ?? "") === "mymod::Thing")
    if (thingRows.length === 0) failures.push("C7: the local-module decoy produced no row — the control measured nothing")
    for (const r of thingRows) {
      const md: any = r.metadata ?? {}
      if (md.languageNamespace || md.packageScope || md.importedName) {
        failures.push(`C7: a path rooted at the LOCAL module \`mymod\` carried a claim (${r.type} -> ${r.target})`)
      }
    }
  }
  // C1 — a class that measured nothing must not pass.
  for (const [k, v] of Object.entries(counts)) if (v === 0) failures.push(`C1: claim class ${k} fired ZERO times — the census measured nothing`)

  console.log("rust claim census — real analyzer over a synthetic project, claims re-checked by the arbiter")
  console.log(`manifest dependencies (read by the served TOML grammar): ${[...deps].sort().join(", ")}`)
  console.log(`importedName ${counts.importedName} · packageScope ${counts.packageScope} · prelude-namespace ${counts.namespacePrelude} · std-path-namespace ${counts.namespaceStdPath} · builtin-namespace ${counts.namespaceBuiltin}`)
  if (failures.length > 0) {
    for (const f of failures) console.log(`  FAIL ${f}`)
    console.log(`\nFAIL — ${failures.length} claim(s)/control(s) did not check out.`)
    rmSync(dir, { recursive: true, force: true })
    process.exitCode = 1
    return
  }
  console.log("\nPASS — every emitted claim verified by the arbiter's own check, every control passed (C1 fired for all five classes, C2 none refuted, C3 decoys absent, C4 strict-absent, C5 the inline-module mount, C6 every std-path claim states a system root, C7 the local-module decoy carried no claim).")
  rmSync(dir, { recursive: true, force: true })
}

main().catch((e) => { console.error(e); process.exit(1) })
