import Database from "better-sqlite3"

/**
 * RECONCILE THE `resolved` DROP BY COMPARING THE PRE-POST AND POST STORES DIRECTLY.
 *
 * The lead's 38,176 came from mixing bases (131,307 is the 314,300-row instrument; 93,131 is the
 * symbol-scoped 312,849 population). This script compares like with like:
 *
 *   pre  = .tmp-go-probe/fresh.db   (copied 2026-12-14 20:01, before this post)
 *   post = .tmp-go-probe/post.db    (copied after)
 *
 * For each store, count go rows by bindingPolicy bucket, then diff. The question is not "how many
 * withdrawals exist" but "which policy GAINED rows", because a resolution that moved to any unbound
 * policy left `resolved` — regardless of which guard did it.
 */
const PRE = ".tmp-go-probe/fresh.db"
const POST = ".tmp-go-probe/post.db"

function census(path: string) {
  const db = new Database(path, { readonly: true })
  const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id
  const byPolicy = new Map<string, number>()
  for (const r of db
    .prepare(
      `SELECT COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'(none)') pol, COUNT(*) n
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file  f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
          AND r.target_symbol_id IS NULL
        GROUP BY 1`,
    )
    .all(pid) as any[]) byPolicy.set(String(r.pol), Number(r.n))
  const resolved = Number(
    (db
      .prepare(
        `SELECT COUNT(*) n FROM brain_relationship r
           JOIN brain_symbol s ON s.id = r.source_symbol_id
           JOIN brain_file f ON f.id = s.file_id
          WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
            AND r.target_symbol_id IS NOT NULL`,
      )
      .get(pid) as any).n,
  )
  db.close()
  return { byPolicy, resolved }
}

const pre = census(PRE)
const post = census(POST)
console.log(`go resolved (symbol-scoped): pre ${pre.resolved} -> post ${post.resolved}  (${post.resolved - pre.resolved})`)
console.log("")
const keys = new Set([...pre.byPolicy.keys(), ...post.byPolicy.keys()])
const rows: Array<[string, number, number]> = []
for (const k of keys) rows.push([k, pre.byPolicy.get(k) ?? 0, post.byPolicy.get(k) ?? 0])
rows.sort((a, b) => Math.abs(b[2] - b[1]) - Math.abs(a[2] - a[1]))
console.log("UNBOUND ROWS BY POLICY — DELTA (which policy GAINED rows this run)")
console.log("")
let gained = 0
for (const [k, a, b] of rows) {
  const d = b - a
  if (d === 0) continue
  gained += d
  console.log(`  ${String(d).padStart(7)}  ${k.padEnd(44)} ${a} -> ${b}`)
}
console.log(`  ${String(gained).padStart(7)}  TOTAL unbound gain`)
console.log("")
console.log(`  resolved drop: ${post.resolved - pre.resolved}`)
console.log(`  unbound gain : ${gained}`)
console.log(
  `  ${Math.abs(gained) === Math.abs(post.resolved - pre.resolved) ? "RECONCILED — the drop is exactly the unbound gain" : "NOT RECONCILED — the difference is a population/basis effect"}`,
)
