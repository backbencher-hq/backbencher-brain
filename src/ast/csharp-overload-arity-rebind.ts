/**
 * C# — OVERLOAD DISAMBIGUATION BY ARGUMENT COUNT, READ FROM CORPUS SOURCE.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS MODULE IS DELIBERATELY ISOLATED, AND THAT IS THE POINT
 *
 * Every other arm in this lane reads the STORE alone: the r1 restore, the namespace-external arms,
 * and the static-qualifier rebind all decide from `brain_relationship` + `brain_symbol`. This one
 * does not. It READS THE CITED SOURCE LINE to recover an argument count the store never recorded,
 * so it belongs in its own file where that instrument-class change is visible and reviewable rather
 * than blended into a pass that a reader would assume is store-only.
 *
 * Authorization for that change was given explicitly, on three stated grounds: 677 is a real
 * population, two independent discriminator rules agree completely on it, and every store-only arm
 * has exhausted itself.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE POPULATION, MEASURED
 *
 * The 2,358 `calls` rows the static-qualifier pass could not take are ones where the qualifier names
 * exactly ONE project class but that class declares MORE THAN ONE member of the target name. The
 * store carries `csharpCallExpression` (the CALLEE PATH, e.g. `JsonConvert.DeserializeObject`) and
 * `brain_symbol.parameters` (a JSON array per overload), but **no argument count anywhere** — probed
 * explicitly, `argumentCount`/`argCount`/`arity`/`parameterCount`/`args`/`argumentTypes`/
 * `callArguments` all present on 0 rows.
 *
 * Arity is recoverable from the cited source line by balanced-parenthesis scanning:
 *     1,978 of 2,358 (83.88%) recoverable; 380 are multi-line calls the line does not close.
 *
 * Of the 2,358, after matching recovered arity against each overload's parameter count:
 *     arity selects EXACTLY ONE overload        677  (28.71%)   <- this pass
 *     arity matches MORE than one               1,300 (55.13%)  <- same arity, differ by TYPE
 *     arity matches no overload                     1
 *     arity not recoverable                       380
 *
 * A stricter rule (`required <= arity <= total`, honouring optional parameters) selects the SAME 677
 * targets — the two rules agree completely, which is what makes the discriminator trustworthy.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY 1,300 STAY AMBIGUOUS, AND WHY THAT IS NOT A DEFECT IN THIS PASS
 *
 * 64.2% of the 570 overload groups contain same-arity duplicates that differ only by parameter TYPE
 * (`('JsonConvert','SerializeObject') [1,2,2,3,2,3,3,4]`). Arity cannot separate those; only argument
 * TYPES can, and the store carries none. They are left withdrawn rather than guessed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SAFETY: A MISSING OR AMBIGUOUS ARITY NEVER PRODUCES A BINDING
 *
 * Every early exit leaves the row exactly as it was. The pass only writes when the recovered arity
 * matches exactly one overload of exactly one class, and it verifies that overload is declared by
 * the class the qualifier names.
 */

import { readFileSync } from "node:fs"
import { join as joinPath } from "node:path"

/** The policy written on a row this pass resolves, so the decision is auditable. */
export const CSHARP_ARITY_POLICY = "resolved-csharp-overload-by-argument-count"

export interface CSharpArityOutcome {
  /** Withdrawn overloaded `calls` rows examined. */
  scanned: number
  /** Rows bound to exactly one overload. */
  resolved: number
  /** Arity could not be read off the cited line (multi-line call, or the line moved). */
  arityUnreadable: number
  /** Arity matched more than one overload (same arity, differ by type). */
  ambiguous: number
  /** Arity matched no overload of the class. */
  noMatch: number
  /** The class or the symbol source could not be located. */
  noTarget: number
}

/**
 * Count top-level arguments inside a balanced `( ... )` group starting at `open`.
 * Returns null when the group does not close on this line.
 */
function sliceArgs(line: string, open: number): string | null {
  let depth = 0
  let i = open
  let quote: string | null = null
  while (i < line.length) {
    const c = line[i]!
    if (quote !== null) {
      if (c === "\\") { i += 2; continue }
      if (c === quote) quote = null
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === "(") {
      depth++
    } else if (c === ")") {
      depth--
      if (depth === 0) return line.slice(open + 1, i)
    }
    i++
  }
  return null
}

/** Split a balanced argument list into top-level arguments. */
function countArgs(inner: string | null): number | null {
  if (inner === null) return null
  const s = inner.trim()
  if (s.length === 0) return 0
  let depth = 0
  let n = 1
  let quote: string | null = null
  let i = 0
  while (i < s.length) {
    const c = s[i]!
    if (quote !== null) {
      if (c === "\\") { i += 2; continue }
      if (c === quote) quote = null
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === "(" || c === "[" || c === "{" || c === "<") {
      depth++
    } else if (c === ")" || c === "]" || c === "}" || c === ">") {
      depth--
    } else if (c === "," && depth === 0) {
      n++
    }
    i++
  }
  return n
}

export function applyCSharpOverloadArityRebind(
  rawDb: any,
  projectId: string,
  corpusRoot: string,
  onlySourceFileIds?: string[],
): CSharpArityOutcome {
  const out: CSharpArityOutcome = {
    scanned: 0,
    resolved: 0,
    arityUnreadable: 0,
    ambiguous: 0,
    noMatch: 0,
    noTarget: 0,
  }

  // ── overload groups: (class name, member name) -> [{paramCount, symbolId}] ─────────────────
  const overloads = new Map<string, Array<{ pc: number; sid: string }>>()
  const classCount = new Map<string, number>()
  for (const r of rawDb
    .prepare(
      `SELECT c.name AS cn, m.name AS mn, m.parameters AS params, m.id AS sid, c.id AS cid
         FROM brain_symbol m
         JOIN brain_symbol c ON c.id = m.owner_symbol_id
         JOIN brain_file f ON f.id = m.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND c.symbol_type = 'class' AND m.name IS NOT NULL`,
    )
    .all(projectId) as any[]) {
    const cn = String(r.cn ?? "")
    const mn = String(r.mn ?? "")
    if (cn.length === 0 || mn.length === 0) continue
    let pc = 0
    try {
      const arr = r.params ? JSON.parse(String(r.params)) : []
      pc = Array.isArray(arr) ? arr.length : 0
    } catch { pc = 0 }
    const key = `${cn}\u0001${mn}`
    const arr = overloads.get(key)
    if (arr) arr.push({ pc, sid: String(r.sid) })
    else overloads.set(key, [{ pc, sid: String(r.sid) }])
    classCount.set(cn, (classCount.get(cn) ?? 0) + 1)
  }
  // Distinct class ids per name, to enforce "qualifier names exactly one class".
  const distinctClasses = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS sid, s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp' AND s.symbol_type = 'class'`,
    )
    .all(projectId) as any[]) {
    const n = String(r.n ?? "")
    let set = distinctClasses.get(n)
    if (!set) { set = new Set(); distinctClasses.set(n, set) }
    set.add(String(r.sid))
  }

  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND ss.file_id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS n,
              json_extract(r.metadata, '$.csharpCallExpression') AS ce,
              f.relative_path AS p, r.line_number AS ln
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(f.language, '') = 'csharp'
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
          AND instr(COALESCE(json_extract(r.metadata, '$.csharpCallExpression'), ''), '.') > 0
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 1,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy', '$.reasonCode'),
              '$.bindingPolicy', '${CSHARP_ARITY_POLICY}',
              '$.bindingBasis', 'csharp-overload-arity',
              '$.reasonCode', 'argument-count-matched-exactly-one-declared-overload-of-the-qualifier-class',
              '$.arityProof', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
  )

  const lineCache = new Map<string, string[] | null>()
  const linesOf = (rel: string): string[] | null => {
    if (lineCache.has(rel)) return lineCache.get(rel)!
    let v: string[] | null = null
    try {
      v = readFileSync(joinPath(corpusRoot, rel), "utf-8").split("\n")
    } catch { v = null }
    lineCache.set(rel, v)
    return v
  }

  for (const r of rows) {
    const ce = String(r.ce ?? "")
    const dot = ce.indexOf(".")
    if (dot <= 0) continue
    const qualifier = ce.slice(0, dot)
    const member = String(r.n ?? "")
    // Only the overloaded-static population: exactly one class, more than one member.
    if ((distinctClasses.get(qualifier)?.size ?? 0) !== 1) continue
    const group = overloads.get(`${qualifier}\u0001${member}`)
    if (!group || group.length <= 1) continue

    out.scanned++
    const lines = linesOf(String(r.p ?? ""))
    if (!lines) { out.noTarget++; continue }
    const line = lines[Number(r.ln) - 1]
    if (typeof line !== "string") { out.arityUnreadable++; continue }
    const at = line.indexOf(ce)
    if (at < 0) { out.arityUnreadable++; continue }
    const paren = line.indexOf("(", at + ce.length)
    if (paren < 0) { out.arityUnreadable++; continue }
    const arity = countArgs(sliceArgs(line, paren))
    if (arity === null) { out.arityUnreadable++; continue }

    const hits = group.filter((o) => o.pc === arity)
    if (hits.length === 0) { out.noMatch++; continue }
    if (hits.length > 1) { out.ambiguous++; continue }

    const ok = bind.run(
      hits[0]!.sid,
      `the call '${ce}' passes ${arity} argument(s), and the unique project class '${qualifier}' declares exactly one '${member}' overload with ${arity} parameter(s); the other ${group.length - 1} overload(s) of that name in that class take a different parameter count. Argument count was read from the cited source line because the store records no arity.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.resolved++
  }
  return out
}
