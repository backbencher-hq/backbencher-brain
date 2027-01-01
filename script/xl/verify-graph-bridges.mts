// verify-graph-bridges.mts — the gate for the OPT-IN bridge plane on the graph
// and impact read surfaces.
//
// Proves that stored `brain_bridge_link` + `brain_bridge_fact` rows are exposed
// on the graph and impact surfaces ONLY when the caller opts in, and are always
// clearly labelled:
//
//   default graph traversal
//     - no `bridge` edges in callers/callees (the call graph stays clean);
//     - `summary.bridgesIncluded` is false and `bridgeEdgesExcluded.notSearched`
//       is true, so `bridgeEdges: 0` cannot be read as "there are no bridges";
//     - `edgesByType` has no `bridge` key.
//   includeBridges: true
//     - the stored link appears as a `bridge` edge with a mechanism label,
//       contract key, cardinality and both endpoints;
//     - `summary.bridgeEdges` / `summary.edgesByType.bridge` count it;
//     - `summary.bridgesIncluded` is true.
//   impact
//     - default: `bridgeDependents` is empty and `bridgeDeclaration.included` is
//       false;
//     - includeBridges: true: `bridgeDependents` carries the labelled link
//       (mechanism, contract key, both endpoints, cardinality, direction) and it
//       is NOT mixed into `impact`.
//   door
//     - bb_graph / bb_impact refuse a non-boolean `includeBridges`.
//
// Seeded store only: no real source is parsed; the minimal brain_file /
// brain_symbol rows are enough for graph root resolution, and the bridge rows
// are inserted with the same prepared statements validation/tools/
// bb_cross_language/verify-bridge-plane.ts uses.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx script/xl/verify-graph-bridges.mts

import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const DATA = mkdtempSync(join(tmpdir(), "bb-graph-bridges-"))
process.env.BB_DATA_DIR = DATA
process.env.BB_NO_AUTO_REFRESH = "1"
const P = "graphbridges0000000000000000000000000"

let checks = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = ""): void => {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

async function main(): Promise<void> {
  const { BrainDatabase } = await import("../../src/brain/database.ts")
  const { graphTraversal } = await import("../../src/intelligence/graph/graph-engine.ts")
  const { computeImpact } = await import("../../src/lsp/impact.ts")
  const { createToolHandlers } = await import("../../src/mcp/tool-handlers.ts")

  mkdirSync(join(DATA, "projects", P), { recursive: true })
  const raw: any = await (BrainDatabase as any).getRawInstance(P)

  const file = (rel: string, lang: string) =>
    raw
      .prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
      .run(`${P}:${rel}`, P, `/g/${rel}`, rel, lang, `h-${rel}`)
  const sym = (fileId: string, name: string, line = 1) =>
    raw
      .prepare(
        "INSERT OR REPLACE INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, byte_start, byte_end, gravity_score) VALUES (?,?,?,?,?,?,?,?,?,?)",
      )
      .run(`${fileId}:${name}:${line}`, P, fileId, name, "function", line, line, 0, 10, 1)

  // Two endpoints of one contract hand-off, and one decoy with no bridge so the
  // empty default set can be compared against a populated opt-in set.
  file("mobile/lib/user_repository.dart", "dart")
  file("mobile/android/UserChannel.kt", "kotlin")
  file("web/api.ts", "typescript")
  sym(`${P}:mobile/lib/user_repository.dart`, "fetchUser", 5)
  sym(`${P}:mobile/android/UserChannel.kt`, "configure", 3)
  sym(`${P}:web/api.ts`, "lonely", 20)

  const insFact = raw.prepare(`
    INSERT INTO brain_bridge_fact (
      id, project_id, mechanism, role, evidence_kind, certainty, contract_key,
      from_kind, from_name, from_file, from_line, from_method,
      to_kind, to_name, to_file, to_line, to_method,
      witness, line, source_file, source_language, target_language,
      derived_at, time_created, time_updated
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  const now = Date.now()
  const dartFact = `${P}:bridge:mobile/lib/user_repository.dart:platform-channel:requests`
  const ktFact = `${P}:bridge:mobile/android/UserChannel.kt:platform-channel:defines`
  insFact.run(
    dartFact, P, "platform-channel", "requests", "ast", "declared", "com.example.app/users|getUser",
    "symbol", "fetchUser", "mobile/lib/user_repository.dart", 5, null,
    "external", "com.example.app/users", null, null, null,
    "invokeMethod", 5, "mobile/lib/user_repository.dart", "dart", "kotlin",
    now, now, now,
  )
  insFact.run(
    ktFact, P, "platform-channel", "defines", "ast", "declared", "com.example.app/users|getUser",
    "symbol", "configure", "mobile/android/UserChannel.kt", 3, null,
    "external", "com.example.app/users", null, null, null,
    "setMethodCallHandler", 3, "mobile/android/UserChannel.kt", "kotlin", "dart",
    now, now, now,
  )
  raw
    .prepare(
      `INSERT OR IGNORE INTO brain_bridge_link (id, project_id, mechanism, contract_key, define_fact_id, request_fact_id,
         define_language, request_language, cardinality, time_created, time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(`${P}:bridge-link:pc`, P, "platform-channel", "com.example.app/users|getUser", ktFact, dartFact, "kotlin", "dart", "1:1", now, now)

  // ── 1. DEFAULT: the call graph stays clean ────────────────────────────────
  const def = await graphTraversal(P, "configure", { direction: "both", maxDepth: 2 })
  const defEdges = [...def.callers, ...def.callees]
  check(
    "default: no bridge edges in callers/callees",
    defEdges.every((e) => e.relationshipType !== "bridge"),
    JSON.stringify(defEdges.map((e) => e.relationshipType)),
  )
  check(
    "default: summary declares the bridge plane was NOT searched",
    def.summary.bridgesIncluded === false && def.summary.bridgeEdges === 0 && def.summary.bridgeEdgesExcluded.notSearched === true,
    JSON.stringify({ included: def.summary.bridgesIncluded, edges: def.summary.bridgeEdges, excluded: def.summary.bridgeEdgesExcluded }),
  )
  check("default: edgesByType has no bridge key", !("bridge" in def.summary.edgesByType), JSON.stringify(def.summary.edgesByType))

  // ── 2. OPT-IN: the bridge edge appears, labelled, and the summary counts it ─
  const on = await graphTraversal(P, "configure", { direction: "both", maxDepth: 2, includeBridges: true })
  const onEdges = [...on.callers, ...on.callees]
  const bridgeEdges = onEdges.filter((e) => e.relationshipType === "bridge")
  check(
    "includeBridges: a bridge edge is emitted for the stored link",
    bridgeEdges.length > 0,
    `edges=${onEdges.length} types=${JSON.stringify(onEdges.map((e) => e.relationshipType))}`,
  )
  const labelled = bridgeEdges.find(
    (e) =>
      e.bridgeMechanism === "platform-channel" &&
      e.contractKey === "com.example.app/users|getUser" &&
      e.cardinality === "1:1" &&
      e.bridgeEndpoint?.side === "define" &&
      e.bridgeEndpoint?.fromName === "configure" &&
      e.bridgeEndpoint?.counterpartName === "fetchUser",
  )
  check(
    "includeBridges: the bridge edge carries mechanism, contract key, cardinality, side and both endpoints",
    !!labelled,
    JSON.stringify(bridgeEdges[0]),
  )
  check(
    "includeBridges: summary counts the bridge edge and declares the plane searched",
    on.summary.bridgesIncluded === true &&
      on.summary.bridgeEdges === 1 &&
      on.summary.edgesByType.bridge === 1 &&
      on.summary.bridgeEdgesExcluded.notSearched === false,
    JSON.stringify({ included: on.summary.bridgesIncluded, edges: on.summary.bridgeEdges, byType: on.summary.edgesByType, excluded: on.summary.bridgeEdgesExcluded }),
  )
  check(
    "includeBridges: bridge edge carries the fact witness and link id, and its rowId is the link id",
    !!labelled && labelled.bridgeWitness === "setMethodCallHandler" && labelled.rowId === `${P}:bridge-link:pc` && labelled.bridgeLinkId === `${P}:bridge-link:pc`,
    JSON.stringify({ witness: labelled?.bridgeWitness, rowId: labelled?.rowId, linkId: labelled?.bridgeLinkId }),
  )
  check(
    "includeBridges: every bridge edge is labelled with its mechanism (no unlabelled bridge row)",
    bridgeEdges.every((e) => typeof e.bridgeMechanism === "string" && e.bridgeMechanism.length > 0),
    JSON.stringify(bridgeEdges.map((e) => e.bridgeMechanism)),
  )

  // A symbol with no touching link: searched, none — distinguished from "not searched".
  const none = await graphTraversal(P, "lonely", { direction: "both", maxDepth: 2, includeBridges: true })
  check(
    "includeBridges on a symbol with no touching link: searched and none, never 'not searched'",
    none.summary.bridgesIncluded === true &&
      none.summary.bridgeEdges === 0 &&
      none.summary.bridgeEdgesExcluded.notSearched === false &&
      none.summary.bridgeEdgesExcluded.bridgesInStore === 1 &&
      none.summary.bridgeEdgesExcluded.bridgesNotEmitted === 1,
    JSON.stringify({ included: none.summary.bridgesIncluded, edges: none.summary.bridgeEdges, excluded: none.summary.bridgeEdgesExcluded }),
  )

  // ── 3. IMPACT: separate section, never mixed into dependents ──────────────
  const impactDefault = await computeImpact(raw, P, "configure")
  check(
    "impact default: bridgeDependents is empty and the declaration says not included",
    impactDefault.bridgeDependents.length === 0 &&
      impactDefault.bridgeDeclaration.included === false &&
      impactDefault.impact.every((d) => d.relationshipType !== "bridge"),
    JSON.stringify({ deps: impactDefault.bridgeDependents, decl: impactDefault.bridgeDeclaration }),
  )
  const impactOn = await computeImpact(raw, P, "configure", {}, undefined, { includeBridges: true })
  const bd = impactOn.bridgeDependents
  check(
    "impact includeBridges: bridgeDependents carries the labelled link (mechanism, key, endpoints, cardinality, direction)",
    bd.length === 1 &&
      bd[0].mechanism === "platform-channel" &&
      bd[0].contractKey === "com.example.app/users|getUser" &&
      bd[0].cardinality === "1:1" &&
      bd[0].direction === "define" &&
      bd[0].symbol.name === "configure" &&
      bd[0].counterpart.name === "fetchUser" &&
      bd[0].linkId === `${P}:bridge-link:pc`,
    JSON.stringify(bd),
  )
  check(
    "impact includeBridges: bridge links are NOT mixed into the call-graph dependents",
    impactOn.impact.every((d) => d.relationshipType !== "bridge"),
    JSON.stringify(impactOn.impact.map((d) => d.relationshipType)),
  )
  check(
    "impact includeBridges: bridgeDeclaration reports the plane searched and readable",
    impactOn.bridgeDeclaration.included === true && impactOn.bridgeDeclaration.storeReadable === true && impactOn.bridgeDeclaration.candidates === 1,
    JSON.stringify(impactOn.bridgeDeclaration),
  )

  // ── 4. DOOR: the MCP tools accept the boolean and refuse a non-boolean ─────
  const handlers: Record<string, (a: any, c: any) => Promise<any>> = createToolHandlers()
  const graphBad = await handlers.bb_graph!({ symbol: "configure", includeBridges: "yes" }, { projectId: P })
  check(
    "door: bb_graph refuses a non-boolean includeBridges",
    graphBad?.isError === true && String(graphBad?.content?.[0]?.text ?? "").includes("includeBridges must be a boolean"),
    String(graphBad?.content?.[0]?.text ?? "").slice(0, 200),
  )
  const graphGood = await handlers.bb_graph!({ symbol: "configure", includeBridges: true }, { projectId: P })
  const graphGoodText = String(graphGood?.content?.[0]?.text ?? "")
  check(
    "door: bb_graph accepts includeBridges: true and declares the bridge summary",
    graphGood?.isError !== true && JSON.parse(graphGoodText)?.summary?.bridgesIncluded === true,
    graphGoodText.slice(0, 200),
  )
  const impactBad = await handlers.bb_impact!({ symbol: "configure", includeBridges: "yes" }, { projectId: P })
  check(
    "door: bb_impact refuses a non-boolean includeBridges",
    impactBad?.isError === true && String(impactBad?.content?.[0]?.text ?? "").includes("includeBridges must be a boolean"),
    String(impactBad?.content?.[0]?.text ?? "").slice(0, 200),
  )
  const impactGood = await handlers.bb_impact!({ symbol: "configure", includeBridges: true }, { projectId: P })
  const impactGoodText = String(impactGood?.content?.[0]?.text ?? "")
  check(
    "door: bb_impact accepts includeBridges: true and publishes bridgeDependents separately",
    impactGood?.isError !== true && Array.isArray(JSON.parse(impactGoodText)?.data?.bridgeDependents) && JSON.parse(impactGoodText).data.bridgeDependents.length === 1,
    impactGoodText.slice(0, 200),
  )

  // ── 5. JAVA ROW (JAVA-W3-X-006): a Java Spring route ↔ TypeScript fetch link is
  //      traversed as a bridge edge from the JAVA side too. The fixture's existing
  //      row is dart↔kotlin; this proves the JVM/HTTP family is not special-cased out
  //      of the opt-in bridge plane.
  file("src/main/java/com/example/orders/OrderController.java", "java")
  sym(`${P}:src/main/java/com/example/orders/OrderController.java`, "getOrder", 20)
  sym(`${P}:web/api.ts`, "loadOrder", 30)
  const javaFact = `${P}:bridge:src/main/java/com/example/orders/OrderController.java:http-contract:defines`
  const tsFact = `${P}:bridge:web/api.ts:http-contract:requests`
  insFact.run(
    javaFact, P, "http-contract", "defines", "ast", "declared", "GET /api/orders/{}",
    "route", "/api/orders/{}", "src/main/java/com/example/orders/OrderController.java", 21, "GET",
    "symbol", "getOrder", "src/main/java/com/example/orders/OrderController.java", 21, null,
    'java Mapping "/api/orders/{id}"', 21, "src/main/java/com/example/orders/OrderController.java", "java", null,
    now, now, now,
  )
  insFact.run(
    tsFact, P, "http-contract", "requests", "ast", "declared", "GET /api/orders/5",
    "symbol", "loadOrder", "web/api.ts", 31, null,
    "route", "/api/orders/5", "web/api.ts", 31, "GET",
    "fetch(\"/api/orders/5\")", 31, "web/api.ts", "typescript", null,
    now, now, now,
  )
  raw
    .prepare(
      `INSERT OR IGNORE INTO brain_bridge_link (id, project_id, mechanism, contract_key, define_fact_id, request_fact_id,
         define_language, request_language, cardinality, time_created, time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(`${P}:bridge-link:java-order`, P, "http-contract", "GET /api/orders/{}", javaFact, tsFact, "java", "typescript", "1:1", now, now)

  const javaOn = await graphTraversal(P, "getOrder", { direction: "both", maxDepth: 2, includeBridges: true })
  const javaBridgeEdges = [...javaOn.callers, ...javaOn.callees].filter(
    (e) => e.relationshipType === "bridge" && e.bridgeMechanism === "http-contract",
  )
  // The traversal emits the link on both sides of the pair; the edge OUT of the Java
  // handler (`getOrder`) is the one that proves the Java side is traversed.
  const javaOut = javaBridgeEdges.find(
    (e) => e.from.endsWith(":getOrder:20") && e.to.endsWith(":loadOrder:30"),
  )
  check(
    "includeBridges: a Java Spring route ↔ TypeScript fetch link traverses from the Java handler (http-contract, contract key, counterpart)",
    !!javaOut &&
      javaOut.contractKey === "GET /api/orders/{}" &&
      javaOut.bridgeEndpoint?.side === "define" &&
      javaOut.bridgeEndpoint?.toName === "getOrder" &&
      javaOut.bridgeEndpoint?.counterpartName === "loadOrder",
    JSON.stringify(javaBridgeEdges.map((e) => ({ from: e.from, to: e.to, side: e.bridgeEndpoint?.side, toName: e.bridgeEndpoint?.toName, cp: e.bridgeEndpoint?.counterpartName }))),
  )

  // ── 6. SELF-PAIR LINK (TS-C5-003) ──────────────────────────────────────────
  // An import-path link has ONE fact for both sides (`define_fact_id == request_fact_id`).
  // Before the fix, graph traversal resolved the counterpart from the SAME fact's
  // `from_name`, so the bridge edge pointed at the IMPORTER again (a synthetic node
  // named with the importer's absolute file path) instead of the imported target.
  file("web/Widget.vue", "vue")
  sym(`${P}:web/Widget.vue`, "widget", 1)
  file("web/useWidget.ts", "typescript")
  sym(`${P}:web/useWidget.ts`, "useWidget", 4)
  const importFact = `${P}:bridge:web/useWidget.ts:import-path:imports:./Widget`
  insFact.run(
    importFact, P, "import-path", "imports", "ast", "declared", null,
    "file", "web/useWidget.ts", "web/useWidget.ts", null, null,
    "file", "./Widget.vue", "web/Widget.vue", null, null,
    'typescript import "./Widget.vue"', null, "web/useWidget.ts", "typescript", null,
    now, now, now,
  )
  raw
    .prepare(
      `INSERT OR IGNORE INTO brain_bridge_link (id, project_id, mechanism, contract_key, define_fact_id, request_fact_id,
         define_language, request_language, cardinality, time_created, time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(`${P}:bridge-link:import`, P, "import-path", "import-path:web/useWidget.ts->./Widget.vue", importFact, importFact, "typescript", "vue", "1:1", now, now)

  const selfOn = await graphTraversal(P, "useWidget", { direction: "both", maxDepth: 1, includeBridges: true, rootFile: "web/useWidget.ts" } as any)
  const selfEdges = [...selfOn.callers, ...selfOn.callees].filter(
    (e) => e.relationshipType === "bridge" && e.bridgeMechanism === "import-path",
  )
  const selfOut = selfEdges.find((e) => e.from.endsWith(":useWidget:4"))
  check(
    "includeBridges (self-pair import-path): the edge names the TARGET file/symbol, not the importer again",
    !!selfOut &&
      selfOn.nodes[selfOut.to]?.file === "web/Widget.vue" &&
      selfOut.bridgeEndpoint?.counterpartFile === "web/Widget.vue" &&
      selfOut.bridgeEndpoint?.counterpartName === "web/Widget.vue",
    JSON.stringify(selfEdges.map((e) => ({ from: e.from, to: e.to, toFile: selfOn.nodes[e.to]?.file, ep: e.bridgeEndpoint }))),
  )
  check(
    "includeBridges (self-pair import-path): the outgoing edge's target node is NOT the importer's own file",
    !!selfOut && selfOn.nodes[selfOut.to]?.file !== "web/useWidget.ts",
    JSON.stringify(selfEdges.map((e) => ({ from: e.from, to: e.to, toFile: selfOn.nodes[e.to]?.file }))),
  )
  const selfImpact = await computeImpact(raw, P, "useWidget", {}, "web/useWidget.ts" as any, { includeBridges: true })
  const selfDep = selfImpact.bridgeDependents.find((d) => d.mechanism === "import-path")
  check(
    "impact includeBridges (self-pair import-path): symbol names the impacted SYMBOL (not an absolute file path) and counterpart names the target file",
    !!selfDep &&
      selfDep.symbol.name === "useWidget" &&
      selfDep.symbol.file === "web/useWidget.ts" &&
      selfDep.counterpart.file === "web/Widget.vue",
    JSON.stringify(selfImpact.bridgeDependents),
  )

  raw.close?.()
  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
  try {
    rmSync(DATA, { recursive: true, force: true })
  } catch {}
}

await main()
