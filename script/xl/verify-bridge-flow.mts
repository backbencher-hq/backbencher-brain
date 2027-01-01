// verify-bridge-flow.mts — the END-TO-END CROSS-LANGUAGE BRIDGE FLOW gate.
//
// One gate that walks a real index of `validation/cross-language-fixtures/
// bridge-contract/` through every public surface in the bridge pipeline:
//
//   1. index the fixture with the real CLI (isolated BB_DATA_DIR, --force)
//   2. stored fact + link tables: expected mechanisms and cross-language pairs
//   3. `bb_cross_language` through the real tool CLI — bridge facts/links,
//      declaredAbsent, cluster coverage, and a symbol with no bridge fact
//   4. hover: `storedBridgeFactsForSymbol` + `bridgeSection` and the rendered
//      hover card (`hover()`), for a bridged symbol and an unbridged one
//   5. graph: `graphTraversal(..., { includeBridges: true })` emits a labelled
//      bridge edge; default traversal leaves the plane unsearched
//   6. impact: `computeImpact(..., { includeBridges: true })` produces
//      bridgeDependents; default reports the plane not included
//   7. idempotency: incremental re-index and `--post` do not duplicate rows
//
// It reuses no seeded rows: every fact, link, edge and section below comes from
// parsing the fixture files on disk and reading the resulting store.
//
// Run: npx tsx script/xl/verify-bridge-flow.mts

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = resolve(import.meta.dirname, "..", "..")
const FIXTURE = join(ROOT, "validation/cross-language-fixtures/bridge-contract")
const TSX = join(ROOT, "node_modules/.bin/tsx")
const CLI = join(ROOT, "src/cli/index.ts")
const ENV_BASE = { ...process.env, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" }

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

function runCli(args: string[], env: NodeJS.ProcessEnv, timeout = 300_000): string {
  return execFileSync(TSX, [CLI, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  })
}

async function main(): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), "bb-bridge-flow-"))
  const dataDir = join(work, ".bbdata")
  const proj = join(work, "proj")
  mkdirSync(dataDir, { recursive: true })
  cpSync(FIXTURE, proj, { recursive: true })
  const env = { ...ENV_BASE, BB_DATA_DIR: dataDir }

  try {
    // ── 1. INDEX: real CLI, real fixture ────────────────────────────────────
    let indexOk = true
    try {
      runCli(["index", proj, "--force"], env)
    } catch (e: any) {
      indexOk = false
      check("indexing the fixture succeeded (CLI --force)", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
    }
    if (indexOk) check("indexing the fixture succeeded (CLI --force)", true)

    const projectsDir = join(dataDir, "projects")
    let projectId = ""
    try {
      projectId = readdirSync(projectsDir)[0] ?? ""
    } catch {}
    const dbPath = projectId ? join(projectsDir, projectId, "brain.db") : ""
    check("the index produced a store with a project id", projectId !== "" && existsSync(dbPath), dbPath || "(no project dir)")
    if (!projectId || !existsSync(dbPath)) {
      report()
      return
    }

    process.env.BB_DATA_DIR = dataDir
    process.env.BB_NO_AUTO_REFRESH = "1"
    const Database = (await import("better-sqlite3")).default
    const db = new Database(dbPath, { readonly: true })

    // ── 2. STORED FACTS + LINKS ─────────────────────────────────────────────
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((t) => t.name)
    check("brain_bridge_fact table exists", tables.includes("brain_bridge_fact"))
    check("brain_bridge_link table exists", tables.includes("brain_bridge_link"))

    const factCount = (db.prepare(`SELECT COUNT(*) AS c FROM brain_bridge_fact`).get() as { c: number }).c
    check("analyzer emitted and stored bridge facts", factCount >= 20, `got ${factCount}`)

    const mechanisms = new Set(
      (db.prepare(`SELECT DISTINCT mechanism FROM brain_bridge_fact`).all() as Array<{ mechanism: string }>).map((r) => r.mechanism),
    )
    for (const mech of ["http-contract", "platform-channel", "ffi", "subprocess", "message-contract", "generated-code", "schema-contract"]) {
      check(`bridge fact mechanism present: ${mech}`, mechanisms.has(mech), `seen ${JSON.stringify([...mechanisms].sort())}`)
    }

    const links = db
      .prepare(`SELECT mechanism, contract_key, define_language, request_language, cardinality FROM brain_bridge_link`)
      .all() as Array<{ mechanism: string; contract_key: string | null; define_language: string | null; request_language: string | null; cardinality: string }>
    check("links were derived from the facts", links.length >= 15, `got ${links.length}`)
    const has = (mech: string, from: string, to: string): boolean =>
      links.some((l) => l.mechanism === mech && l.define_language === from && l.request_language === to)
    check("dart ↔ kotlin platform-channel link", has("platform-channel", "kotlin", "dart"), JSON.stringify(links))
    check("dart ↔ swift platform-channel link", has("platform-channel", "swift", "dart"), JSON.stringify(links))
    check("python ↔ typescript HTTP link", has("http-contract", "python", "typescript"), JSON.stringify(links))
    check("csharp ↔ c FFI link", has("ffi", "c", "csharp") || has("ffi", "csharp", "c"), JSON.stringify(links))
    check("typescript → python subprocess link", has("subprocess", "typescript", "python"), JSON.stringify(links))
    check("graphql ↔ typescript schema-contract link (gql query → SDL Query.user)", has("schema-contract", "graphql", "typescript"), JSON.stringify(links))

    // ── 3. bb_cross_language THROUGH THE REAL TOOL CLI ──────────────────────
    const toolCall = (symbol: string): any => {
      const raw = runCli(["tool", "bb_cross_language", "--dir", proj, "--args", JSON.stringify({ symbol })], env)
      return JSON.parse(raw)
    }
    // `loadUser` (web/api.ts) requests GET /api/users/{} — it owns an http-contract fact.
    const loadUser = toolCall("loadUser")
    const lb = loadUser?.bridge
    check(
      "bb_cross_language: bridged symbol has bridge facts",
      Array.isArray(lb?.facts) && lb.facts.length > 0 && lb.facts.some((f: any) => f.mechanism === "http-contract" && f.role === "requests"),
      JSON.stringify(lb?.facts),
    )
    check(
      "bb_cross_language: bridged symbol has bridge links with endpoints and cardinality",
      Array.isArray(lb?.links) && lb.links.length > 0 && lb.links.every((l: any) => typeof l.mechanism === "string" && typeof l.cardinality === "string"),
      JSON.stringify(lb?.links),
    )
    check("bb_cross_language: bridge.declaredAbsent is false for a bridged symbol", lb?.declaredAbsent === false, JSON.stringify(lb?.declaredAbsent))
    check(
      "bb_cross_language: cluster coverage is available",
      lb?.clusterCoverage?.available === true,
      JSON.stringify(lb?.clusterCoverage),
    )
    const webCluster = (lb?.clusterCoverage?.clusters ?? []).find((c: any) => c.id === "web-backend")
    check(
      "bb_cross_language: web-backend cluster names its present languages (typescript, python, …)",
      !!webCluster &&
        webCluster.languagesPresent.includes("typescript") &&
        webCluster.languagesPresent.includes("python") &&
        Array.isArray(webCluster.missingLanguages),
      JSON.stringify(webCluster),
    )
    check(
      "bb_cross_language: cluster coverage reports factsByMechanism and linkCount",
      typeof lb?.clusterCoverage?.factsByMechanism?.["http-contract"] === "number" && lb?.clusterCoverage?.linkCount === links.length,
      JSON.stringify({ factsByMechanism: lb?.clusterCoverage?.factsByMechanism, linkCount: lb?.clusterCoverage?.linkCount }),
    )

    // `formatUser` (web/util.ts) holds NO bridge fact — absence must be declared.
    const formatUser = toolCall("formatUser")
    check(
      "bb_cross_language: symbol with no bridge fact shows bridge.declaredAbsent true",
      formatUser?.bridge?.declaredAbsent === true && (formatUser?.bridge?.facts ?? []).length === 0,
      JSON.stringify(formatUser?.bridge),
    )
    check(
      "bb_cross_language: absent bridge carries an absence note",
      typeof formatUser?.bridge?.absenceNote === "string" && formatUser.bridge.absenceNote.length > 0,
      JSON.stringify(formatUser?.bridge?.absenceNote),
    )

    // ── 4. HOVER: storedBridgeFactsForSymbol + bridgeSection ────────────────
    const { storedBridgeFactsForSymbol, bridgeSection } = await import(join(ROOT, "src/lsp/bridge_facts.ts"))
    const loadUserFacts = storedBridgeFactsForSymbol(db as any, projectId, "loadUser", ["web/api.ts"])
    check(
      "hover read: storedBridgeFactsForSymbol finds the bridged symbol's facts and links",
      loadUserFacts.facts.length > 0 && loadUserFacts.links.length > 0 && loadUserFacts.declaredAbsent === false,
      JSON.stringify({ facts: loadUserFacts.totalFacts, links: loadUserFacts.totalLinks }),
    )
    const loadUserSection = bridgeSection(loadUserFacts.facts, loadUserFacts.links)
    check(
      "hover read: bridgeSection renders non-empty labelled section text",
      loadUserSection.length > 0 &&
        loadUserSection.includes("**bridge facts**") &&
        loadUserSection.includes("http-contract") &&
        loadUserSection.includes("/api/users/{}"),
      loadUserSection.slice(0, 200),
    )
    const formatUserFacts = storedBridgeFactsForSymbol(db as any, projectId, "formatUser", ["web/util.ts"])
    check(
      "hover read: unbridged symbol declares absent with no facts",
      formatUserFacts.declaredAbsent === true && formatUserFacts.facts.length === 0 && formatUserFacts.links.length === 0,
      JSON.stringify(formatUserFacts),
    )
    check("hover read: unbridged symbol's bridgeSection is empty", bridgeSection(formatUserFacts.facts, formatUserFacts.links) === "")

    // The rendered hover card carries the same section.
    const { hover } = await import(join(ROOT, "src/lsp/hover.ts"))
    const hovered = await hover(db as any, { filePath: join(proj, "web/api.ts"), position: { line: 2, character: 17 } })
    check(
      "hover card: bridged symbol renders a bridge section",
      hovered.data?.bridgeSection?.includes("http-contract") === true &&
        hovered.contents?.value?.includes("bridge facts") === true,
      JSON.stringify(hovered.data?.bridgeSection)?.slice(0, 160),
    )
    const hoveredQuiet = await hover(db as any, { filePath: join(proj, "web/util.ts"), position: { line: 0, character: 17 } })
    check(
      "hover card: unbridged symbol renders no bridge section text",
      !hoveredQuiet.data?.bridgeSection,
      JSON.stringify(hoveredQuiet.data?.bridgeSection),
    )

    // ── 5. GRAPH: opt-in bridge edges ───────────────────────────────────────
    const { graphTraversal } = await import(join(ROOT, "src/intelligence/graph/graph-engine.ts"))
    const graphDefault = await graphTraversal(projectId, "configure", {
      direction: "both",
      maxDepth: 2,
      rootFile: "mobile/android/UserChannel.kt",
    } as any)
    check(
      "graph default: no bridge edges in callers/callees",
      [...graphDefault.callers, ...graphDefault.callees].every((e: any) => e.relationshipType !== "bridge"),
      JSON.stringify([...graphDefault.callers, ...graphDefault.callees].map((e: any) => e.relationshipType)),
    )
    check(
      "graph default: summary declares the bridge plane not searched",
      graphDefault.summary.bridgesIncluded === false &&
        graphDefault.summary.bridgeEdges === 0 &&
        graphDefault.summary.bridgeEdgesExcluded.notSearched === true,
      JSON.stringify({ included: graphDefault.summary.bridgesIncluded, edges: graphDefault.summary.bridgeEdges, excluded: graphDefault.summary.bridgeEdgesExcluded }),
    )
    const graphOn = await graphTraversal(projectId, "configure", {
      direction: "both",
      maxDepth: 2,
      rootFile: "mobile/android/UserChannel.kt",
      includeBridges: true,
    } as any)
    const bridgeEdges = [...graphOn.callers, ...graphOn.callees].filter((e: any) => e.relationshipType === "bridge")
    check(
      "graph includeBridges: a labelled bridge edge appears",
      bridgeEdges.length > 0,
      `edges=${bridgeEdges.length}`,
    )
    const labelled = bridgeEdges.find(
      (e: any) =>
        e.bridgeMechanism === "platform-channel" &&
        e.contractKey === "com.example.app/users|getUser" &&
        e.bridgeEndpoint?.side === "define" &&
        e.bridgeEndpoint?.fromName === "configure" &&
        e.bridgeEndpoint?.counterpartName === "(module)",
    )
    check(
      "graph includeBridges: bridge edge carries mechanism, contract key, endpoint side and both endpoints",
      !!labelled,
      JSON.stringify(bridgeEdges[0]),
    )
    check(
      "graph includeBridges: summary counts the bridge edge and declares the plane searched",
      graphOn.summary.bridgesIncluded === true &&
        graphOn.summary.bridgeEdges > 0 &&
        graphOn.summary.edgesByType.bridge === graphOn.summary.bridgeEdges &&
        graphOn.summary.bridgeEdgesExcluded.notSearched === false,
      JSON.stringify({ included: graphOn.summary.bridgesIncluded, edges: graphOn.summary.bridgeEdges, byType: graphOn.summary.edgesByType, excluded: graphOn.summary.bridgeEdgesExcluded }),
    )

    // ── 6. IMPACT: opt-in bridge dependents ─────────────────────────────────
    const { computeImpact } = await import(join(ROOT, "src/lsp/impact.ts"))
    const impactDefault = await computeImpact(db as any, projectId, "configure", {}, "mobile/android/UserChannel.kt" as any)
    check(
      "impact default: bridgeDependents empty and declaration says not included",
      impactDefault.bridgeDependents.length === 0 &&
        impactDefault.bridgeDeclaration.included === false &&
        impactDefault.impact.every((d: any) => d.relationshipType !== "bridge"),
      JSON.stringify({ deps: impactDefault.bridgeDependents, decl: impactDefault.bridgeDeclaration }),
    )
    const impactOn = await computeImpact(db as any, projectId, "configure", {}, "mobile/android/UserChannel.kt" as any, { includeBridges: true })
    const bd = impactOn.bridgeDependents
    check(
      "impact includeBridges: bridgeDependents carries the labelled platform-channel link",
      bd.length > 0 &&
        bd.some(
          (d: any) =>
            d.mechanism === "platform-channel" &&
            d.contractKey === "com.example.app/users|getUser" &&
            // RUST-W4-X-09 (wave 5): cardinality is per CONTRACT KEY over the complete cross-family
            // pair set. This key has TWO defines (Kotlin + Swift) and ONE Dart request, so the
            // honest label is M:N — the earlier 1:1 was a local bucket count that said 1:1 only
            // while each pair was labelled in isolation.
            d.cardinality === "M:N" &&
            d.direction === "define" &&
            d.symbol?.name === "configure" &&
            d.counterpart?.name === "(module)",
        ),
      JSON.stringify(bd),
    )
    check(
      "impact includeBridges: bridge links are not mixed into call-graph dependents",
      impactOn.impact.every((d: any) => d.relationshipType !== "bridge"),
      JSON.stringify(impactOn.impact.map((d: any) => d.relationshipType)),
    )
    check(
      "impact includeBridges: declaration reports plane included and readable",
      impactOn.bridgeDeclaration.included === true &&
        impactOn.bridgeDeclaration.storeReadable === true &&
        impactOn.bridgeDeclaration.candidates === bd.length,
      JSON.stringify(impactOn.bridgeDeclaration),
    )

    // ── 6b. STALE MECHANISM INVARIANT (TS-C5-005) ───────────────────────────
    // A row that lost its cross-language claim (a refused binding, an unresolved
    // row) must not keep a bridge mechanism: `bridge_mechanism IS NOT NULL` with
    // `is_cross_language = 0` says "bridge" and "not a bridge" in the same row.
    // The fixture's web/util.ts side has refused file-level imports; assert the two
    // columns agree across the whole store.
    const contradictory = db
      .prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE COALESCE(is_cross_language, 0) = 0 AND bridge_mechanism IS NOT NULL`)
      .get() as { c: number }
    check(
      "no row carries a bridge mechanism while claiming NOT cross-language (columns agree)",
      Number(contradictory.c) === 0,
      `contradictory rows: ${contradictory.c}`,
    )

    // ── 7. IDEMPOTENCY: re-index does not duplicate ─────────────────────────
    const counts = (): { f: number; l: number } => ({
      f: (db.prepare(`SELECT COUNT(*) AS c FROM brain_bridge_fact`).get() as { c: number }).c,
      l: (db.prepare(`SELECT COUNT(*) AS c FROM brain_bridge_link`).get() as { c: number }).c,
    })
    const before = counts()
    let incrementalOk = true
    try {
      runCli(["index", proj], env)
    } catch (e: any) {
      incrementalOk = false
      check("incremental re-index succeeded", false, String(e?.stderr ?? e?.message ?? e).slice(0, 300))
    }
    if (incrementalOk) check("incremental re-index succeeded", true)
    const afterIncremental = counts()
    check(
      "incremental re-index does not duplicate bridge facts or links",
      afterIncremental.f === before.f && afterIncremental.l === before.l,
      JSON.stringify({ before, afterIncremental }),
    )
    let postOk = true
    try {
      runCli(["index", proj, "--post"], env)
    } catch (e: any) {
      postOk = false
      check("derived --post re-index succeeded", false, String(e?.stderr ?? e?.message ?? e).slice(0, 300))
    }
    if (postOk) check("derived --post re-index succeeded", true)
    const afterPost = counts()
    check(
      "--post does not duplicate bridge facts or links",
      afterPost.f === before.f && afterPost.l === before.l,
      JSON.stringify({ before, afterPost }),
    )

    db.close()
  } finally {
    try {
      rmSync(work, { recursive: true, force: true })
    } catch {}
  }
  report()
}

function report(): void {
  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
}

await main()
