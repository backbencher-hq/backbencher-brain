// verify-cli-bridges.mts — the gate for `bb bridges [dir] [--json]`.
//
// Proves the one-command cross-language report on the real bridge-contract
// fixture, with one pure-Go file ADDED so a present language that emits no
// bridge fact is truly MISSING (the fixture alone covers every present bank):
//   - `bb bridges <dir> --json` is parseable, `available: true`;
//   - facts by mechanism and link counts by mechanism+cardinality appear;
//   - the added language is named in `languagesWithoutFacts` AND in the
//     cluster's `missingLanguages`;
//   - human output prints the counts and a MISSING line;
//   - a store without bridge tables reports `available: false` with null
//     counts (not established, never fake zeros).
//
// Run: npx tsx script/xl/verify-cli-bridges.mts
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = resolve(import.meta.dirname, "..", "..")
const FIXTURE = join(ROOT, "validation/cross-language-fixtures/bridge-contract")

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

function runCli(args: string[], env: NodeJS.ProcessEnv): string {
  return execFileSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "src/cli/index.ts"), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 300_000,
  })
}

function report(): void {
  if (failures.length > 0) {
    console.error(`\nFAILED: ${failures.length} of ${checks} check(s)`)
    for (const f of failures) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log(`\nPASSED: ${checks} checks`)
}

async function main(): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), "bb-cli-bridges-"))
  const dataDir = join(work, ".bbdata")
  const proj = join(work, "proj")
  mkdirSync(dataDir, { recursive: true })
  cpSync(FIXTURE, proj, { recursive: true })
  // A present language with NO bridge fact: Go triggers `web-backend`, is on disk,
  // and emits nothing the bridge analyzers recognize — so it must be named MISSING.
  writeFileSync(join(proj, "extra.go"), "package main\n\nfunc main() { println(\"pure go, no bridge\") }\n")

  try {
    try {
      runCli(["index", proj, "--force"], { BB_DATA_DIR: dataDir })
    } catch (e: any) {
      check("indexing the fixture stack succeeded", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
      report()
      return
    }

    // ── JSON mode ────────────────────────────────────────────────────────────
    let out = ""
    try {
      out = runCli(["bridges", proj, "--json"], { BB_DATA_DIR: dataDir })
    } catch (e: any) {
      check("bb bridges --json runs", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
      report()
      return
    }
    let r: any = null
    try {
      r = JSON.parse(out)
    } catch {
      check("--json output is parseable JSON", false, out.slice(0, 200))
      report()
      return
    }
    check("--json output is parseable JSON", true)
    check("hasIndex is true", r?.hasIndex === true)
    check("bridge plane available", r?.available === true, JSON.stringify(r?.absentReason))
    check("bridge facts were counted", (r?.bridgeFacts?.total ?? 0) > 0, String(r?.bridgeFacts?.total))
    check(
      "facts by mechanism carry http-contract",
      (r?.bridgeFacts?.byMechanism?.["http-contract"] ?? 0) > 0,
      JSON.stringify(r?.bridgeFacts?.byMechanism),
    )
    check("bridge links were counted", (r?.bridgeLinks?.total ?? 0) > 0, String(r?.bridgeLinks?.total))
    check(
      "links carry mechanism+cardinality (1:1 and/or M:N)",
      Object.values(r?.bridgeLinks?.byMechanismAndCardinality ?? {}).some(
        (m: any) => (m?.["1:1"] ?? 0) + (m?.["M:N"] ?? 0) > 0,
      ),
      JSON.stringify(r?.bridgeLinks?.byMechanismAndCardinality),
    )
    check(
      "links by mechanism contain a known bridge mechanism",
      ["http-contract", "ffi", "platform-channel", "subprocess", "generated-code"].some(
        (m) => (r?.bridgeLinks?.byMechanism?.[m] ?? 0) > 0,
      ),
      JSON.stringify(r?.bridgeLinks?.byMechanism),
    )
    check(
      "cluster coverage named the present-but-factless language (go)",
      (r?.languagesWithoutFacts ?? []).includes("go"),
      JSON.stringify(r?.languagesWithoutFacts),
    )
    const clusters: any[] = r?.clusters ?? []
    check("cluster coverage has clusters in scope", clusters.length > 0)
    const webBackend = clusters.find((c) => c.id === "web-backend")
    check(
      "web-backend cluster names go as MISSING",
      !!webBackend && webBackend.languagesPresent.includes("go") && webBackend.missingLanguages.includes("go"),
      JSON.stringify(webBackend),
    )
    check(
      "every missing language is present and not covered (coverage is consistent)",
      clusters.every((c) =>
        c.missingLanguages.every(
          (l: string) => c.languagesPresent.includes(l) && !c.coveredLanguages.includes(l),
        ),
      ),
      JSON.stringify(clusters.map((c) => ({ id: c.id, missing: c.missingLanguages }))),
    )

    // ── human mode ───────────────────────────────────────────────────────────
    try {
      const text = runCli(["bridges", proj], { BB_DATA_DIR: dataDir })
      check("human output names the bridge facts count", /bridge facts: \d+/.test(text), text.slice(0, 300))
      check("human output names the bridge links count", /bridge links: \d+/.test(text), text.slice(0, 300))
      check("human output names the missing language", /MISSING:.*\bgo\b/.test(text), text.slice(0, 800))
      check("human output names languages without facts", /languages without bridge facts:.*\bgo\b/.test(text), text.slice(0, 800))
    } catch (e: any) {
      check("bb bridges human mode runs", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
    }

    // ── absent bridge tables → available:false, null counts ─────────────────
    const bare = join(work, "bare")
    mkdirSync(bare, { recursive: true })
    writeFileSync(join(bare, "main.go"), "package main\nfunc main() {}\n")
    const bareData = join(work, ".bbdata-bare")
    mkdirSync(bareData, { recursive: true })
    try {
      runCli(["index", bare, "--force"], { BB_DATA_DIR: bareData })
      // Drop the bridge tables to simulate an older store.
      const projectsDir = join(bareData, "projects")
      const id = readdirSync(projectsDir)[0]!
      const dbPath = join(projectsDir, id, "brain.db")
      const Database = (await import("better-sqlite3")).default
      const db = new Database(dbPath)
      db.exec(`DROP TABLE IF EXISTS brain_bridge_fact; DROP TABLE IF EXISTS brain_bridge_link;`)
      db.close()
      const outBare = runCli(["bridges", bare, "--json"], { BB_DATA_DIR: bareData })
      const rb = JSON.parse(outBare)
      check("store without bridge tables reports available: false", rb?.available === false, JSON.stringify(rb))
      check(
        "unavailable store reports null counts, not fake zeros",
        rb?.bridgeFacts?.total === null && rb?.bridgeLinks?.total === null && rb?.clusters === null,
        JSON.stringify(rb),
      )
      const textBare = runCli(["bridges", bare], { BB_DATA_DIR: bareData })
      check("human mode says NOT AVAILABLE", /NOT AVAILABLE/.test(textBare), textBare.slice(0, 300))
    } catch (e: any) {
      check("bare-store absent case runs", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  report()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
