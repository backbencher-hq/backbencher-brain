// verify-bridge-plane.ts — the read-surface gate for the TWO-PLANE bridge model.
//
// Proves that `bb_cross_language` exposes the stored bridge plane SEPARATELY from
// the legacy `brain_relationship` facts:
//   - a stored bridge fact + link for a symbol appears under `bridge.facts` /
//     `bridge.links`, with mechanism, endpoints, witness and cardinality;
//   - a symbol with no bridge fact answers declaredAbsent:true with defined absence
//     (and never invents a fact from a name match);
//   - cluster coverage names a present language that emitted no bridge fact
//     (the "linked dart↔kotlin, missed swift" case) instead of leaving it silent;
//   - a project without the bridge tables reports available:false, not zero.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/verify-bridge-plane.ts

import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const DATA = mkdtempSync(join(tmpdir(), "bbbp-gate-"))
process.env.BB_DATA_DIR = DATA
process.env.BB_NO_AUTO_REFRESH = "1"
const P = "bridgeplane000000000000000000000000000"

let checks = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = ""): void => {
  checks++
  if (!ok) {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

async function main(): Promise<void> {
  const { BrainDatabase } = await import("../../../src/brain/database.ts")
  const { createToolHandlers } = await import("../../../src/mcp/tool-handlers.ts")
  mkdirSync(join(DATA, "projects", P), { recursive: true })
  const raw: any = await (BrainDatabase as any).getRawInstance(P)

  const file = (rel: string, lang: string) =>
    raw.prepare("INSERT OR REPLACE INTO brain_file (id, project_id, path, relative_path, language, file_hash) VALUES (?,?,?,?,?,?)")
      .run(`${P}:${rel}`, P, `/g/${rel}`, rel, lang, `h-${rel}`)
  const sym = (fileId: string, name: string, line = 1) =>
    raw.prepare("INSERT OR REPLACE INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, byte_start, byte_end, gravity_score) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(`${fileId}:${name}:${line}`, P, fileId, name, "function", line, line, 0, 10, 1)

  file("mobile/lib/user_repository.dart", "dart")
  file("mobile/android/UserChannel.kt", "kotlin")
  file("mobile/ios/UserChannel.swift", "swift")
  file("web/api.ts", "typescript")
  sym(`${P}:mobile/lib/user_repository.dart`, "fetchUser", 5)
  sym(`${P}:mobile/android/UserChannel.kt`, "configure", 3)
  sym(`${P}:mobile/ios/UserChannel.swift`, "configure", 4)
  sym(`${P}:web/api.ts`, "loadUser", 1)
  sym(`${P}:web/api.ts`, "lonely", 20)

  // Seed the fact plane + one link (dart request ↔ kotlin handler).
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
    "invokeMethod", 5, "mobile/lib/user_repository.dart", "dart", "kotlin|swift", now, now, now,
  )
  insFact.run(
    ktFact, P, "platform-channel", "defines", "ast", "declared", "com.example.app/users|getUser",
    "symbol", "configure", "mobile/android/UserChannel.kt", 3, null,
    "external", "com.example.app/users", null, null, null,
    "setMethodCallHandler", 3, "mobile/android/UserChannel.kt", "kotlin", "dart", now, now, now,
  )
  raw.prepare(
    `INSERT OR IGNORE INTO brain_bridge_link (id, project_id, mechanism, contract_key, define_fact_id, request_fact_id,
       define_language, request_language, cardinality, time_created, time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(`${P}:bridge-link:pc`, P, "platform-channel", "com.example.app/users|getUser", ktFact, dartFact, "kotlin", "dart", "1:1", now, now)

  const handlers: Record<string, (a: any, c: any) => Promise<any>> = createToolHandlers()
  const call = async (args: any) => {
    const r = await handlers.bb_cross_language!(args, { projectId: P })
    return JSON.parse(r?.content?.[0]?.text ?? "{}")
  }

  // 1. A symbol with a bridge fact sees it on the bridge plane, with its link.
  const dart = await call({ symbol: "fetchUser" })
  check("dart request fact is exposed under bridge.facts", (dart.bridge?.facts ?? []).some((f: any) => f.mechanism === "platform-channel" && f.role === "requests"), JSON.stringify(dart.bridge?.facts))
  check("the cross-language link is exposed under bridge.links", (dart.bridge?.links ?? []).length === 1 && dart.bridge.links[0].cardinality === "1:1", JSON.stringify(dart.bridge?.links))
  check("bridge fact carries its witness", (dart.bridge?.facts ?? []).every((f: any) => typeof f.witness === "string" && f.witness.length > 0))
  check("bridge is a separate section from the legacy facts", Array.isArray(dart.facts) && dart.bridge !== undefined)

  // 2. A symbol with no bridge fact is declared absent on the bridge plane.
  const lonely = await call({ symbol: "lonely" })
  check("symbol with no bridge fact is declared absent on the bridge plane", lonely.bridge?.declaredAbsent === true && (lonely.bridge?.facts ?? []).length === 0)
  check("no bridge fact is invented from a name match", (lonely.bridge?.facts ?? []).length === 0)

  // 3. Cluster coverage names the present language with NO facts (swift, here) —
  //    the exact miss the cluster rule exists for.
  const cc = dart.bridge?.clusterCoverage
  check("cluster coverage is available", cc?.available === true, JSON.stringify(cc))
  const flutter = (cc?.clusters ?? []).find((c: any) => c.id === "flutter-mobile")
  check("flutter-mobile cluster is in scope for this stack", !!flutter, JSON.stringify(cc?.clusters?.map((c: any) => c.id)))
  check("swift is NAMED as present with no bridge fact", (flutter?.missingLanguages ?? []).includes("swift"), JSON.stringify(flutter))

  // 3b. A language that RECEIVES a hand-off (it is the target side of a link) counts as
  //     COVERED, not missing — the html→css case where the stylesheet emits no fact of its own.
  //     Here swift gets a link as the request side; it must leave missingLanguages.
  const swiftFact = `${P}:bridge:mobile/ios/UserChannel.swift:platform-channel:requests`
  insFact.run(
    swiftFact, P, "platform-channel", "requests", "ast", "declared", "com.example.app/users|getUser",
    "symbol", "configure", "mobile/ios/UserChannel.swift", 4, null,
    "external", "com.example.app/users", null, null, null,
    "invokeMethod", 4, "mobile/ios/UserChannel.swift", "swift", "kotlin", now, now, now,
  )
  raw.prepare(
    `INSERT OR IGNORE INTO brain_bridge_link (id, project_id, mechanism, contract_key, define_fact_id, request_fact_id,
       define_language, request_language, cardinality, time_created, time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(`${P}:bridge-link:pc-swift`, P, "platform-channel", "com.example.app/users|getUser", ktFact, swiftFact, "kotlin", "swift", "1:1", now, now)
  const flutterLinked = ((await call({ symbol: "fetchUser" })).bridge?.clusterCoverage?.clusters ?? []).find((c: any) => c.id === "flutter-mobile")
  check("a language that receives a link is COVERED, not missing", !(flutterLinked?.missingLanguages ?? []).includes("swift"), JSON.stringify(flutterLinked))

  // 4. A project whose store predates the bridge tables reports NOT ESTABLISHED,
  //    never a silent zero.
  const rawNoTables = {
    prepare: (_sql: string) => ({ all: () => [], get: () => ({ c: 0 }) }),
  }
  try {
    const { bridgeClusterCoverage } = await import("../../../src/lsp/bridge_facts.ts")
    // Simulate a store missing brain_bridge_fact: file query works, fact query throws.
    const failing = {
      prepare: (sql: string) => ({
        all: () => {
          if (sql.includes("brain_bridge_fact")) throw new Error("no such table: brain_bridge_fact")
          return [{ language: "dart" }]
        },
        get: () => ({ c: 0 }),
      }),
    }
    const r = bridgeClusterCoverage(failing as any, P)
    check("absent bridge tables leave availability unestablished, not zero", r.available === false)
    void rawNoTables
  } catch (e: any) {
    check("absent bridge tables leave availability unestablished, not zero", false, e?.message)
  }

  raw.close?.()
  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
  try { rmSync(DATA, { recursive: true, force: true }) } catch {}
}

await main()
