/**
 * M14 — the WORKER-BOUNDARY metadata seam.
 *
 * WHAT THIS PINS AND WHY NOTHING ELSE COULD. `symbol.metadata` does not travel
 * from an analyzer to `brain_symbol` on its own: it is filtered by the allowlist
 * in `src/ast/pool-worker.ts`'s symbol mapper, and only the keys that allowlist
 * NAMES survive. `parallel-indexer.ts` then binds those keys into real columns.
 *
 * So a key can be PUBLISHED by an analyzer, BOUND by the store, and still be
 * NULL on every row — because the allowlist did not name it. Measured before
 * this file existed: `is_override`, `is_getter`, `is_setter` and
 * `api_contract_path` were NULL on 214,235 of 214,235 symbols, while
 * `isOverride` was published by 16 analyzers, `apiContractPath` by 8,
 * `isGetter` by 2 and `isSetter` by 1.
 *
 * WHY `script/m14/run-fixtures.ts` CANNOT SEE IT. Every fixture in this
 * repository calls `ASTEngine.parseFile` DIRECTLY. The worker's `parseFile`
 * (a different function, in `pool-worker.ts`) is the ONLY path that runs the
 * mapper, and the indexer calls THAT. So the whole fixture suite is structured
 * to miss this hop: a fixture can assert a metadata key on the analyzer's return
 * value, pass, and the key still never reach the database. That is the
 * occurrence-is-not-emission gap one hop further out than usual.
 *
 * THE RULE THIS GATE APPLIES. For each published key, a fixture symbol that
 * CARRIES the fact must carry it across the worker parse, and a symbol where the
 * fact is ABSENT must not acquire it. The second half is not decoration: `false`
 * and absent are different facts (`parallel-indexer.ts` writes NULL only for
 * absent), so a mapper that wrote `isOverride: false` unconditionally would pass
 * the first half and destroy the distinction the store's three-state column
 * exists for.
 *
 * RUN: npx tsx script/m14/verify-worker-metadata-seam.ts
 *      (or `bun run script/m14/verify-worker-metadata-seam.ts`)
 */
import * as path from "path"
import * as fs from "fs"
import * as os from "os"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")

type Failure = { check: string; message: string }
const problems: Failure[] = []
function fail(check: string, message: string): void {
  problems.push({ check, message })
}

/** Write one fixture source to a temp dir so the worker sees a real file. */
async function withFixtureSource<T>(name: string, content: string, fn: (p: string) => Promise<T>): Promise<T> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "bb-worker-seam-"))
  const p = path.join(dir, name)
  await fs.promises.writeFile(p, content, "utf8")
  try {
    return await fn(p)
  } finally {
    try {
      await fs.promises.rm(dir, { recursive: true, force: true })
    } catch {}
  }
}

async function main(): Promise<void> {
  const { parseFile } = await import("../../src/ast/pool-worker")

  // ── FIXTURE: a subclass method with an `override` modifier, an accessor pair,
  // and a class that declares none of them (the negative control).
  const tsSource = `
class BaseShape {
  get area(): number { return 0 }
  set area(_value: number) {}
  describe(): string { return "base" }
}

class Circle extends BaseShape {
  private _r: number = 1
  get area(): number { return 3 * this._r }
  set area(value: number) { this._r = value }
  override describe(): string { return "circle" }
}
`
  const tsResult = await withFixtureSource("shape.ts", tsSource, (p) => parseFile(p, ROOT))
  const tsSyms: any[] = tsResult?.symbols ?? []

  const find = (name: string, owner?: string): any | undefined =>
    tsSyms.find((s) => s.name === name && (owner === undefined || s.ownerName === owner))

  // ── CHECK A: isOverride on the overriding method, and ABSENT on the base one.
  const circleDescribe = find("describe", "Circle")
  const baseDescribe = find("describe", "BaseShape")
  if (!circleDescribe) {
    fail("isOverride", "expected symbol `describe` owned by `Circle` is entirely absent from the worker parse")
  } else if (circleDescribe.metadata?.isOverride !== true) {
    fail("isOverride", `\`Circle.describe\` declares \`override\` but the worker parse carries isOverride=${JSON.stringify(circleDescribe.metadata?.isOverride)} — the mapper dropped it`)
  }
  if (!baseDescribe) {
    fail("isOverride", "expected symbol `describe` owned by `BaseShape` is entirely absent from the worker parse")
  } else if ("isOverride" in (baseDescribe.metadata ?? {})) {
    fail("isOverride", `\`BaseShape.describe\` declares NO override, so the key must stay ABSENT; the worker parse carries isOverride=${JSON.stringify(baseDescribe.metadata?.isOverride)} — false and absent are different facts`)
  }

  // ── CHECK B: isGetter / isSetter cross the boundary where an analyzer publishes them.
  // The TS analyzer does not classify accessors (dart does), so this check asserts the
  // general property: IF the analyzer published the flag, it must survive. It reads the
  // direct analyzer result as the oracle, which is exactly the value the mapper is
  // supposed to forward.
  const { ASTEngine } = await import("../../src/ast/engine")
  const direct = await ASTEngine.parseFile(
    path.join(ROOT, "validation/m14/fixtures/typescript/override-getter-setter-metadata.ts"),
    fs.readFileSync(path.join(ROOT, "validation/m14/fixtures/typescript/override-getter-setter-metadata.ts"), "utf8"),
    { projectRoot: ROOT },
  )
  const directByName = new Map<string, any>()
  for (const s of (direct?.symbols ?? []) as any[]) directByName.set(`${s.ownerName ?? ""}:${s.name}`, s)

  const workerForSame = await parseFile(
    path.join(ROOT, "validation/m14/fixtures/typescript/override-getter-setter-metadata.ts"),
    ROOT,
  )
  for (const s of (workerForSame?.symbols ?? []) as any[]) {
    const oracle = directByName.get(`${s.ownerName ?? ""}:${s.name}`)
    if (!oracle) continue
    for (const key of ["isGetter", "isSetter", "isOverride", "apiContractPath"] as const) {
      const published = (oracle.metadata ?? {})[key]
      const survived = (s.metadata ?? {})[key]
      if (published === undefined || published === false) continue
      if (survived !== published) {
        fail(key, `the analyzer published ${key}=${JSON.stringify(published)} on \`${s.ownerName ?? ""}:${s.name}\` and the worker parse carries ${JSON.stringify(survived)} — the mapper dropped it`)
      }
    }
  }

  // ── CHECK C: apiContractPath (a STRING) survives where the analyzer sets it.
  // A symbol with an api contract is the only place this can be observed, so this
  // asserts the inverse direction too: no symbol may carry an EMPTY string, because
  // "" is neither a path nor an absence.
  for (const s of tsSyms) {
    const v = s.metadata?.apiContractPath
    if (v !== undefined && (typeof v !== "string" || v.length === 0)) {
      fail("apiContractPath", `symbol \`${s.name}\` carries apiContractPath=${JSON.stringify(v)} — a non-empty string or ABSENT are the only two shapes`)
    }
  }

  if (problems.length > 0) {
    process.stderr.write(`\n✗ WORKER METADATA SEAM: ${problems.length} failure(s)\n`)
    for (const p of problems) process.stderr.write(`   [${p.check}] ${p.message}\n`)
    process.exitCode = 1
    return
  }
  process.stdout.write("✓ worker metadata seam: isOverride / isGetter / isSetter / apiContractPath survive the worker boundary\n")
}

main().catch((e) => {
  process.stderr.write(`worker metadata seam probe threw: ${e?.stack ?? e}\n`)
  process.exitCode = 1
})
