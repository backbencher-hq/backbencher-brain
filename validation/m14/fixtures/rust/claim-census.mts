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
anyhow = "1"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
tracing = "0.1"
`

// The subject: every claim class, plus the decoys that must stay silent.
const LIB_RS = `use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use tracing::instrument;

pub mod util;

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
`

const UTIL_RS = `pub fn helper() -> usize {
    0
}
`

/** The dependency set, read from the manifest by the SERVED TOML GRAMMAR (a second reader). */
async function manifestDependencies(tomlText: string): Promise<Set<string>> {
  const out = new Set<string>()
  const tree = await (await getParser("toml")).parse(tomlText)
  const DEP_SECTIONS = ["dependencies", "dev-dependencies", "build-dependencies"]
  const walk = (n: any, table: string): void => {
    const t = String(n?.type ?? "")
    if (t === "table") {
      let header = ""
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        const ct = String(c?.type ?? "")
        if (ct === "bare_key" || ct === "dotted_key" || ct === "quoted_key") header += String(c.text)
      }
      for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), header.trim())
      return
    }
    if (t === "pair" && DEP_SECTIONS.includes(table)) {
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        const ct = String(c?.type ?? "")
        if (ct === "bare_key" || ct === "dotted_key" || ct === "quoted_key") { out.add(String(c.text)); break }
      }
      return
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), table)
  }
  walk(tree.rootNode, "")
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

  const counts = { importedName: 0, packageScope: 0, namespacePrelude: 0, namespaceBuiltin: 0 }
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
      else counts.namespaceBuiltin++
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

  // C1 — a class that measured nothing must not pass.
  for (const [k, v] of Object.entries(counts)) if (v === 0) failures.push(`C1: claim class ${k} fired ZERO times — the census measured nothing`)

  console.log("rust claim census — real analyzer over a synthetic project, claims re-checked by the arbiter")
  console.log(`manifest dependencies (read by the served TOML grammar): ${[...deps].sort().join(", ")}`)
  console.log(`importedName ${counts.importedName} · packageScope ${counts.packageScope} · prelude-namespace ${counts.namespacePrelude} · builtin-namespace ${counts.namespaceBuiltin}`)
  if (failures.length > 0) {
    for (const f of failures) console.log(`  FAIL ${f}`)
    console.log(`\nFAIL — ${failures.length} claim(s)/control(s) did not check out.`)
    rmSync(dir, { recursive: true, force: true })
    process.exitCode = 1
    return
  }
  console.log("\nPASS — every emitted claim verified by the arbiter's own check, every control passed (C1 fired for all four classes, C2 none refuted, C3 decoys absent, C4 strict-absent).")
  rmSync(dir, { recursive: true, force: true })
}

main().catch((e) => { console.error(e); process.exit(1) })
