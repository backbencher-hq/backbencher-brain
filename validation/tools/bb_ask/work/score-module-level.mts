// ASK-018 — FILE-EXACT vs MODULE-LEVEL, computed from a delivered answer's own rows.
//
// WHY THIS EXISTS. ASK-018's claim is that the remaining misses are the RIGHT MODULE and the
// WRONG SIBLING FILE — that the retriever returns the file carrying the CONCEPT while the
// behaviour lives in a sub-object beside it. A file-exact score alone cannot distinguish that
// (a real product, one sub-object off) from a total miss (README.md). This scorer reads an
// EXISTING measurement JSON and reports both, so the two are never conflated.
//
// It does NOT call bb_ask. It scores rows that were produced by measure-bettercap.mts through
// the real `node bin/bb` entry, so it adds no second implementation of the search.
//
// A question counts as MODULE-level when any returned file shares the expected file's parent
// DIRECTORY. On this corpus that is meaningful: `modules/http_proxy/*.go` files are siblings of
// one feature, so `http_proxy_base_sslstriper.go` for the cookietracker question means the
// retriever found the http_proxy feature and picked the wrong sub-object.
//
// Run:
//   node --experimental-strip-types validation/tools/bb_ask/work/score-module-level.mts <MEASURE.json>
import { readFileSync } from "node:fs"

const file = process.argv[2]
if (!file) {
  console.error("usage: score-module-level.mts <measurement.json>")
  process.exit(2)
}

type Row = {
  q: string
  expect: string
  rank: number | null
  top1: boolean
  top3: boolean
  method: string
  got: string[]
  ms: number
}
type Card = { label: string; rows: Row[]; [k: string]: any }

const parsed = JSON.parse(readFileSync(file, "utf8"))
// measure-bettercap.mts writes { configs: [{ ceiling, summary, rows }], … } — one entry per
// config × ceiling. Accept that shape, a bare list, or a single card, so the scorer is not
// welded to one harness's envelope.
const cards: Card[] = Array.isArray(parsed)
  ? parsed
  : Array.isArray(parsed.configs)
    ? parsed.configs.map((c: any) => ({ ...c, label: c.label ?? `${parsed.label ?? "?"} · ceiling ${typeof c.ceiling === "object" ? JSON.stringify(c.ceiling) : c.ceiling}` }))
    : parsed.cards ?? [parsed]

const dirOf = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".")

const summary: any = { file, cards: [] }

for (const card of cards) {
  if (!card?.rows?.length) continue
  const rows = card.rows.filter((r) => r.expect && !r.expect.startsWith("("))
  const fileExact = rows.filter((r) => r.rank !== null && r.rank <= 3).length
  const moduleLevel = rows.filter((r) => {
    const want = dirOf(r.expect)
    return r.got.some((g) => dirOf(g) === want)
  }).length
  const detail = rows.map((r) => {
    const want = dirOf(r.expect)
    const sibling = r.got.find((g) => dirOf(g) === want)
    return {
      q: r.q,
      expect: r.expect,
      rank: r.rank,
      fileExact: r.rank !== null && r.rank <= 3,
      moduleLevel: Boolean(sibling),
      // THE ASK-018 SHAPE: right module, wrong file — the returned sibling's NAME is what a
      // reader sees instead of the behaviour file they asked about.
      wrongSibling: sibling && sibling !== r.expect ? sibling : null,
      method: r.method,
      got: r.got,
    }
  })
  summary.cards.push({
    label: card.label ?? "(unlabelled)",
    questions: rows.length,
    fileExactTop3: fileExact,
    moduleLevelTop3: moduleLevel,
    fileExactPct: Math.round((fileExact / rows.length) * 1000) / 10,
    moduleLevelPct: Math.round((moduleLevel / rows.length) * 1000) / 10,
    wrongSiblingCount: detail.filter((d) => d.wrongSibling).length,
    detail,
  })
}

console.log(JSON.stringify(summary, null, 2))
