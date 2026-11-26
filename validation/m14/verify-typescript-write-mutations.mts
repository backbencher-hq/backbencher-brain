import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const file = fileURLToPath(new URL('./verify-typescript-receiver-writes.mts', import.meta.url))
const run = (args: string[]) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', timeout: 60_000 })
const control = run([])
assert.equal(control.status, 0, control.stdout + control.stderr)
// `nonnull` REMOVED from this gate's list (2026-11-26). Its only `!.run()` site lives in the
// `forVar` scenario, which this gate classifies as UNSUPPORTED — the oracle expects `owner:
// null` there, so disabling the non-null unwrap changes nothing observable and the mutation
// passed as a no-op. A mutation that cannot be observed is not a test. The same behaviour IS
// observed by the `receiver-wrapper-unwrap` fixture (`w!.run()` must carry owner `Worker`) and
// is mutated by `typescript/nonnull-unwrap-disabled` in ts-mutants-run.ts, where it is caught.
for (const mutation of ['invalidate', 'patterns', 'scopes', 'annotation', 'collection', 'callable', 'conditional']) {
  const result = run([`--mutate=${mutation}`])
  assert.equal(result.error, undefined)
  assert.equal(result.signal, null)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.ok(result.stdout.includes(`APPLIED write mutation: ${mutation}`))
  assert.ok(result.stderr.includes('AssertionError'))
  console.log(`Rejected write ${mutation} source mutation`)
}
