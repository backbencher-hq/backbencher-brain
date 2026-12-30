// PYTHON-CENTERED RETIREMENT-DEFAULT GATE (PY-R4-06).
//
// The legacy synthetic writer is retired by default (0.3.x). This fixture stack is
// Python-centered and proves that, with the default (no BB_XL_RETIRE_SYNTHETIC), the
// Python hand-offs are materially present on the NEW plane (`brain_bridge_link` joined to
// its facts) rather than only as legacy `brain_relationship` rows:
//
//   - Flask route ↔ TypeScript fetch   (http-contract, python defines → typescript requests)
//   - TypeScript spawn("python3", ["tools/check.py"]) → Python script (subprocess)
//   - Python requests.get("/api/py/users/1") inside a spawned script (same family, no link)
//
// It asserts, on the store the real CLI writes:
//   1. the two-plane links exist and have the expected mechanism / language direction;
//   2. no synthetic legacy http-contract row duplicates a paired link;
//   3. `src/lsp/bridge_facts.ts` returns the Python facts for the route handler symbol and
//      `src/brain/bridge-links.ts` returns the same project-scoped links (the read surfaces
//      agree with the stored plane).
//
// Run: npx tsx validation/cross-language-fixtures/python-handoffs/verify.mts

import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const HERE = fileURLToPath(new URL(".", import.meta.url))
const ROOT = join(HERE, "..", "..", "..")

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

async function main(): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), "bb-python-handoffs-"))
  cpSync(HERE, work, { recursive: true, filter: (src) => !src.includes("verify.mts") })
  const dataDir = join(work, ".bbdata")
  mkdirSync(dataDir, { recursive: true })

  // No BB_XL_RETIRE_SYNTHETIC override: this is the DEFAULT path.
  const env = { ...process.env, BB_DATA_DIR: dataDir, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" }
  delete env.BB_XL_RETIRE_SYNTHETIC
  try {
    execFileSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "src/cli/index.ts"), "index", work, "--force"], {
      cwd: ROOT,
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    })
  } catch (e: any) {
    check("indexing the python-handoffs fixture succeeded", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
  }

  const { readdirSync } = await import("node:fs")
  let dbPath = ""
  try {
    const projectsDir = join(dataDir, "projects")
    const id = readdirSync(projectsDir)[0]!
    dbPath = join(projectsDir, id, "brain.db")
  } catch {}
  check("the fixture produced a store", dbPath !== "" && existsSync(dbPath), dbPath)
  if (!dbPath) return finish(work)

  const Database = (await import("better-sqlite3")).default
  const db = new Database(dbPath, { readonly: true })

  const links = db
    .prepare(
      `SELECT l.mechanism, l.contract_key AS contractKey, l.define_language AS dl, l.request_language AS rl,
              l.cardinality, df.to_name AS handler, rf.from_name AS caller
         FROM brain_bridge_link l
         JOIN brain_bridge_fact df ON df.id = l.define_fact_id
         JOIN brain_bridge_fact rf ON rf.id = l.request_fact_id`,
    )
    .all() as Array<{ mechanism: string; contractKey: string | null; dl: string | null; rl: string | null; cardinality: string; handler: string | null; caller: string | null }>

  // 1. Python hand-offs are materially present on the new plane.
  check("Python HTTP hand-off is on the new plane (python route defines → typescript requests)",
    links.some((l) => l.mechanism === "http-contract" && l.dl === "python" && l.rl === "typescript" && (l.contractKey ?? "").startsWith("GET /api/py/users/")),
    JSON.stringify(links))
  check("Python route handler get_user is the link's define symbol",
    links.some((l) => l.mechanism === "http-contract" && l.handler === "get_user"),
    JSON.stringify(links))
  check("TypeScript spawn(\"python3\", [...]) → Python subprocess link is on the new plane",
    links.some((l) => l.mechanism === "subprocess" && l.dl === "typescript" && l.rl === "python"),
    JSON.stringify(links))

  // 2. Legacy synthetic rows must not duplicate a paired link (retirement default).
  let legacy = 0
  try {
    legacy = Number(
      (db.prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE bridge_mechanism = 'http-contract'`).get() as any)?.c ?? 0,
    )
  } catch {
    legacy = 0
  }
  check("no legacy synthetic http-contract row duplicates the new-plane link", legacy === 0, `legacy=${legacy}`)

  // 3. The read surfaces agree with the stored plane.
  const projectId = readdirSync(join(dataDir, "projects"))[0]!
  const { storedBridgeFactsForSymbol, bridgeSection } = await import(join(ROOT, "src/lsp/bridge_facts.ts"))
  const facts = (storedBridgeFactsForSymbol as any)(db, projectId, "get_user", ["flask_api.py"], 50)
  check("bridge_facts returns the Python route fact for get_user (not declared absent)",
    facts.declaredAbsent === false && facts.facts.some((f: any) => f.mechanism === "http-contract" && f.fromName === "/api/py/users/{}"),
    JSON.stringify({ absent: facts.declaredAbsent, facts: facts.facts.map((f: any) => f.fromName) }))
  check("bridgeSection renders the route fact and its language direction",
    bridgeSection(facts.facts, facts.links).includes("http-contract") && bridgeSection(facts.facts, facts.links).includes("typescript"),
    bridgeSection(facts.facts, facts.links))

  const { getBridgeLinks } = await import(join(ROOT, "src/brain/bridge-links.ts"))
  const listed = (getBridgeLinks as any)(db, projectId, { mechanism: "http-contract" })
  check("bridge-links lists the project-scoped Python http-contract link",
    listed.links.length >= 1 && listed.links.every((l: any) => l.mechanism === "http-contract"),
    JSON.stringify(listed.links))
  // declared absence vs empty: a mechanism with no facts is empty but readable.
  const none = (getBridgeLinks as any)(db, projectId, { mechanism: "ffi" })
  check("bridge-links reports an empty (not failed) result for a mechanism with no facts",
    none.links.length === 0 && none.storeReadable === true,
    JSON.stringify({ links: none.links.length, readable: none.storeReadable }))

  // 4. bb_cross_language consumer exposes the Python bridge plane (not only the legacy rows).
  process.env.BB_DATA_DIR = dataDir
  const { createToolHandlers } = await import(join(ROOT, "src/mcp/tool-handlers.ts"))
  const handlers: Record<string, (a: any, c: any) => Promise<any>> = createToolHandlers()
  const cl = await handlers.bb_cross_language!({ symbol: "get_user", file: "flask_api.py" }, { projectId })
  // The MCP tool handler returns `{ content: [{ type: "text", text: <JSON> }] }`; a direct
  // handler call in a gate may also return the parsed object.
  const clText = typeof cl === "string" ? cl : cl?.content?.[0]?.text
  const clJson = typeof clText === "string" ? JSON.parse(clText) : cl
  check("bb_cross_language exposes the Python route fact under bridge.facts (not absent)",
    clJson?.bridge?.declaredAbsent === false && (clJson?.bridge?.facts ?? []).some((f: any) => f.mechanism === "http-contract"),
    JSON.stringify(clJson?.bridge))

  // 5. includeBridges is opt-in on graph and impact, with declared absence vs empty.
  const { graphTraversal } = await import(join(ROOT, "src/intelligence/graph/graph-engine.ts"))
  const def = await (graphTraversal as any)(projectId, "get_user", { direction: "both", maxDepth: 2 })
  const on = await (graphTraversal as any)(projectId, "get_user", { direction: "both", maxDepth: 2, includeBridges: true })
  const bridgeEdges = (r: any) => [...(r.callers ?? []), ...(r.callees ?? [])].filter((e: any) => e.relationshipType === "bridge")
  check("graph default: no bridge edges and the plane is declared NOT searched",
    bridgeEdges(def).length === 0 && def.summary?.bridgesIncluded === false && def.summary?.bridgeEdgesExcluded?.notSearched === true,
    JSON.stringify({ n: bridgeEdges(def).length, s: def.summary?.bridgesIncluded, ns: def.summary?.bridgeEdgesExcluded }))
  check("graph includeBridges: the Python route hand-off appears as a labelled bridge edge",
    bridgeEdges(on).length >= 1 && bridgeEdges(on).every((e: any) => e.bridgeMechanism === "http-contract") && on.summary?.bridgesIncluded === true,
    JSON.stringify(bridgeEdges(on).map((e: any) => [e.bridgeMechanism, e.contractKey])))

  const { computeImpact } = await import(join(ROOT, "src/lsp/impact.ts"))
  const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
  const raw: any = await (BrainDatabase as any).getRawInstance(projectId)
  const iDef = await (computeImpact as any)(raw, projectId, "get_user", {})
  const iOn = await (computeImpact as any)(raw, projectId, "get_user", {}, undefined, { includeBridges: true })
  check("impact default: bridgeDependents empty, bridge plane not established",
    (iDef.bridgeDependents ?? []).length === 0 && iDef.bridgeDeclaration?.included === false,
    JSON.stringify(iDef.bridgeDeclaration))
  check("impact includeBridges: Python route hand-off is a bridgeDependent, not mixed into impact",
    (iOn.bridgeDependents ?? []).length >= 1 && (iOn.bridgeDependents ?? []).every((d: any) => d.mechanism === "http-contract"),
    JSON.stringify(iOn.bridgeDependents))

  db.close()
  finish(work)
}

function finish(work: string): void {
  console.log(`\npython-handoffs: ${checks - failures.length}/${checks} checks passed`)
  if (failures.length > 0) {
    console.log(`FAILURES: ${failures.join("; ")}`)
    process.exitCode = 1
  }
  rmSync(work, { recursive: true, force: true })
}

await main()
