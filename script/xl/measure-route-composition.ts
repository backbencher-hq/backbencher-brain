// MEASUREMENT A — unit-level, NO REINDEX.
//
// Feeds the REAL attribute strings harvested from a live aspnetcore store through the REAL
// composition functions in `src/ast/cross-language-bridges.ts`, and reports:
//
//   absolutes   — route declarations the OLD detector could consume on its own
//                 (`[HttpGet("/api/x")]`: a complete, self-sufficient path)
//   composed    — route declarations the NEW controller ∘ action composition normalizes
//   total       — every declaration carrying an attribute route, absolute or composed
//   refused     — declarations that carry a route attribute the composition REFUSES, with
//                 the refusal reason counted (absence must be declared, never silent)
//
// It reads the store through the `sqlite3` CLI on purpose: these are live WAL stores and
// better-sqlite3 cannot open them. The URI is passed with `?mode=ro&immutable=1` so the
// measurement CANNOT mutate the index it is measuring.
//
// Run: npx tsx script/xl/measure-route-composition.ts [project-db-path]
//   default: <corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db
import { execFileSync } from "node:child_process"
import {
  composeAttributeRoute,
  controllerTokenName,
  normalizeRoutePath,
  parseAttributeRouteFacts,
  ROUTE_ACTION_SYMBOL_TYPES,
  type AttributeRouteFacts,
  type ComposedRoute,
  type RouteTokenNames,
} from "../../src/ast/cross-language-bridges.ts"

const DEFAULT_DB =
  "<corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db"
const MAX_BODY_CHARS = 4000

interface SymbolRow {
  id: string
  name: string
  owner: string | null
  symbolType: string
  body: string
}

/** The symbol types that can BE an action — mirrors ROUTE_ACTION_SYMBOL_TYPES in the
 *  detector. A CLASS is the OWNER whose template composes with its methods, never an
 *  action itself. Kept as an explicit copy so the measurement FAILS LOUDLY if the two
 *  drift: `assertTypeVocabularyMatches()` below compares them. */
const ACTION_TYPES = new Set(["method", "function", "constructor", "property", "getter", "setter"])

/** Read-only sqlite3 CLI access. `immutable=1` + `mode=ro` means this call cannot write. */
function sql(dbPath: string, query: string): string {
  return execFileSync(
    "sqlite3",
    [`file:${dbPath}?mode=ro&immutable=1`, "-json", query],
    { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 },
  )
}

function queryRows<T>(dbPath: string, query: string): T[] {
  const out = sql(dbPath, query).trim()
  if (out === "") return []
  return JSON.parse(out) as T[]
}

/** The real attribute strings of every aspnetcore route declaration.
 *
 *  The population is deliberately a SUPERSET filter (the same LIKE list the detector's own
 *  candidate query uses): `parseAttributeRouteFacts` is what decides whether a row actually
 *  carries a route attribute on its DECLARATION, so a `[HttpGet]` mentioned in a doc comment
 *  inside a method body does not inflate the count. */
function harvest(dbPath: string): { symbols: SymbolRow[]; owners: Map<string, SymbolRow> } {
  const rows = queryRows<{ id: string; name: string; owner: string | null; symbolType: string; body: string }>(
    dbPath,
    `SELECT s.id AS id, s.name AS name, s.owner_symbol_id AS owner,
            COALESCE(s.symbol_type, '') AS symbolType,
            substr(COALESCE(s.source_text, ''), 1, ${MAX_BODY_CHARS}) AS body
       FROM brain_symbol s
       JOIN brain_file f ON f.id = s.file_id
      WHERE f.language = 'csharp'
        AND (s.source_text LIKE '%[HttpGet%' OR s.source_text LIKE '%[HttpPost%'
             OR s.source_text LIKE '%[HttpPut%' OR s.source_text LIKE '%[HttpPatch%'
             OR s.source_text LIKE '%[HttpDelete%' OR s.source_text LIKE '%[Route(%')`,
  )
  const symbols = rows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    owner: r.owner === null || r.owner === undefined ? null : String(r.owner),
    symbolType: String(r.symbolType ?? "").toLowerCase(),
    body: String(r.body ?? ""),
  }))

  // The owning declarations, in ONE query rather than one per action.
  const ownerIds = [...new Set(symbols.map((s) => s.owner).filter((o): o is string => !!o))]
  const owners = new Map<string, SymbolRow>()
  const CHUNK = 400
  for (let i = 0; i < ownerIds.length; i += CHUNK) {
    const chunk = ownerIds.slice(i, i + CHUNK)
    const quoted = chunk.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")
    const ownerRows = queryRows<{ id: string; name: string; body: string }>(
      dbPath,
      `SELECT id AS id, name AS name,
              substr(COALESCE(source_text, ''), 1, ${MAX_BODY_CHARS}) AS body
         FROM brain_symbol WHERE id IN (${quoted})`,
    )
    for (const r of ownerRows) {
      owners.set(String(r.id), {
        id: String(r.id),
        name: String(r.name ?? ""),
        owner: null,
        symbolType: "",
        body: String(r.body ?? ""),
      })
    }
  }
  return { symbols, owners }
}

interface Facts {
  action: AttributeRouteFacts
  owner: AttributeRouteFacts | null
  names: RouteTokenNames
}

/** The declarations that really carry a route attribute on their leading block. */
function routeDeclarations(
  symbols: SymbolRow[],
  owners: Map<string, SymbolRow>,
): { decls: Array<{ row: SymbolRow; facts: Facts }>; considered: number } {
  const decls: Array<{ row: SymbolRow; facts: Facts }> = []
  for (const row of symbols) {
    if (!ACTION_TYPES.has(row.symbolType)) continue
    const action = parseAttributeRouteFacts(row.body)
    if (!action.any) continue
    const ownerRow = row.owner ? owners.get(row.owner) : undefined
    const owner = ownerRow ? parseAttributeRouteFacts(ownerRow.body) : null
    decls.push({
      row,
      facts: {
        action,
        owner,
        names: {
          controller: controllerTokenName(ownerRow?.name || row.name),
          action: row.name,
          area: owner?.area ?? action.area ?? null,
        },
      },
    })
  }
  return { decls, considered: symbols.length }
}

/** Would the PRE-FIX detector have consumed this declaration on its own?
 *
 *  The pre-fix arm ran each route regex over the body and required the captured literal to
 *  normalize to a path BY ITSELF. So the honest "before" number is: a method-level template
 *  that is ALREADY an absolute path. A relative template (`"{id}"`) normalizes to null
 *  (no leading `/`), and the class-level `[Route("api/[controller]")]` held `[controller]`,
 *  which in a non-parameter language position is not a path either. */
function preFixAbsoluteCount(decls: Array<{ row: SymbolRow; facts: Facts }>): {
  absolute: number
  absolutePaths: string[]
  relativeOnly: number
} {
  const paths = new Set<string>()
  let relativeOnly = 0
  for (const { facts } of decls) {
    const own = facts.action.routeTemplates.concat(facts.action.verbTemplates)
    const absolutes = own.filter((t) => t.trim().startsWith("/") || t.trim().startsWith("~/"))
    if (absolutes.length === 0) {
      relativeOnly++
      continue
    }
    for (const a of absolutes) {
      const p = normalizeRoutePath(a, "csharp")
      if (p) paths.add(p)
    }
  }
  return { absolute: paths.size, absolutePaths: [...paths].sort(), relativeOnly }
}

/** The measurement is only honest if its type vocabulary IS the detector's. A copy that
 *  silently drifts measures a detector that does not exist — so the copy is checked. */
function assertTypeVocabularyMatches(): void {
  const detector = [...ROUTE_ACTION_SYMBOL_TYPES].sort().join(",")
  const here = [...ACTION_TYPES].sort().join(",")
  if (detector !== here) {
    throw new Error(`type vocabulary drifted from the detector: detector=[${detector}] measure=[${here}]`)
  }
}

const main = (): void => {
  assertTypeVocabularyMatches()
  const dbPath = process.argv[2] ?? DEFAULT_DB
  const { symbols, owners } = harvest(dbPath)
  const { decls } = routeDeclarations(symbols, owners)

  const ratio = (n: number): string => `${((n / decls.length) * 100).toFixed(1)}%`

  console.log(`store: ${dbPath}`)
  console.log(`route-carrying declarations (attribute on the leading block): ${decls.length}`)
  console.log("")

  // ── BEFORE: what the old single-body detector could consume ────────────────
  const before = preFixAbsoluteCount(decls)
  console.log(`BEFORE (absolute path on the action itself): ${before.absolute} normalized paths`)
  console.log(`  declarations with no absolute template of their own: ${before.relativeOnly}`)
  console.log("")

  // ── AFTER: the composed routes ─────────────────────────────────────────────
  const allRoutes: Array<{ row: SymbolRow; route: ComposedRoute }> = []
  const refusedReasons = new Map<string, number>()
  let resolvedDecls = 0
  for (const { row, facts } of decls) {
    const routes = composeAttributeRoute(facts.action, facts.owner, facts.names, "csharp")
    let contributed = false
    for (const route of routes) {
      if (route.path === null) {
        const reason = route.reject ?? "unknown"
        refusedReasons.set(reason, (refusedReasons.get(reason) ?? 0) + 1)
        allRoutes.push({ row, route })
        continue
      }
      contributed = true
      allRoutes.push({ row, route })
    }
    if (contributed) resolvedDecls++
  }
  const composed = allRoutes.filter((r) => r.route.path !== null)
  const uniqueComposed = new Set(composed.map((r) => r.route.path!))
  const patterns = composed.filter((r) => r.route.pattern).length

  console.log(`AFTER (controller ∘ action composition): ${resolvedDecls} of ${decls.length} declarations resolve`)
  console.log(`  composed routes (rows):        ${composed.length}`)
  console.log(`  composed routes (distinct):    ${uniqueComposed.size}`)
  console.log(`  of which PARAMETER patterns:   ${patterns}`)
  console.log("")

  // ── The delta, stated as the two numbers the task asks for ────────────────
  const beforePaths = new Set(before.absolutePaths)
  const afterPaths = new Set(uniqueComposed)
  const newlyReachable = [...afterPaths].filter((p) => !beforePaths.has(p))
  const stillUnreachable = decls.length - resolvedDecls
  console.log("DELTA")
  console.log(`  absolute paths normalized BEFORE: ${before.absolute}`)
  console.log(`  distinct paths normalized AFTER:  ${afterPaths.size}`)
  console.log(`  declarations now resolving:       ${resolvedDecls} / ${decls.length}`)
  console.log(`  newly reachable paths:            ${newlyReachable.length}`)
  console.log(`  declarations still unresolved:    ${stillUnreachable}`)
  console.log("")

  // ── Refusals, DECLARED with a reason (never a silent zero) ────────────────
  if (refusedReasons.size === 0) {
    console.log("REFUSALS: none — every declaration carrying a route attribute composed to a path")
  } else {
    const total = [...refusedReasons.values()].reduce((a, b) => a + b, 0)
    console.log(`REFUSALS: ${total} route(s)`)
    for (const [reason, n] of [...refusedReasons].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${String(n).padStart(5)}  ${reason}`)
    }
  }
  console.log("")

  // ── A sample, so the number can be eyeballed against real text ────────────
  console.log("SAMPLE — 12 composed routes that were previously invisible:")
  const sample = newlyReachable.slice(0, 12)
  for (const p of sample) {
    const src = composed.find((r) => r.route.path === p)!
    const tokens = `${src.route.ownerTemplate} ∘ ${src.route.actionTemplate}`
    console.log(`  ${p}`.padEnd(42) + ` <- ${src.row.name}  [${tokens}]`)
  }
  console.log("")

  // ── Machine-readable line, so the number is not read out of prose ────────
  console.log(
    `[measure] before=${before.absolute} after_distinct=${afterPaths.size} ` +
      `declarations=${decls.length} resolved=${resolvedDecls} newly=${newlyReachable.length} ` +
      `patterns=${patterns} ratio_resolved=${ratio(resolvedDecls)}`,
  )
}

main()
