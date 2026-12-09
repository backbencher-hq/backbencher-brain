// THE HTML ARTIFACT AUDIT (Lead item 3).
//
// The handler wraps the rendered map in a studio shell, and the shell carries the map
// document as a JSON-ESCAPED STRING inside `{"graph": "..."}`. An audit that regexes the
// outer file therefore cannot see the payload at all — the first version of this script
// reported the payload MISSING and was wrong. So the audit DECODES the shell and checks
// the inner document, which is what a browser actually receives.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
import { writeFileSync } from "node:fs"

const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const text = async (a: any) => (await h(a, ctx)).content.map((c: any) => c.text).join("\n")

/** Decode the shell's `{"graph":"<escaped html>"}` envelope to the inner document. */
function innerDocument(shell: string): string | null {
  const key = '"graph":'
  const at = shell.indexOf(key)
  if (at < 0) return null
  let i = at + key.length
  while (i < shell.length && /\s/.test(shell[i]!)) i++
  if (shell[i] !== '"') return null
  // Walk the JSON string literal.
  let out = ""
  let j = i + 1
  while (j < shell.length) {
    const ch = shell[j]!
    if (ch === "\\") {
      const next = shell[j + 1]!
      const map: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }
      if (next === "u") { out += String.fromCharCode(parseInt(shell.slice(j + 2, j + 6), 16)); j += 6; continue }
      out += map[next] ?? next
      j += 2
      continue
    }
    if (ch === '"') return out
    out += ch
    j++
  }
  return null
}

const checks: any[] = []
const ck = (name: string, ok: boolean, detail: any) => checks.push({ name, ok, detail: typeof detail === "string" ? detail.slice(0, 220) : detail })

for (const layout of ["regions", "force"]) {
  const shell = await text({ format: "html", maxNodes: 40, layout })
  const json = JSON.parse(await text({ format: "json", maxNodes: 40, layout }))
  const sm = json.summary
  const inner = innerDocument(shell)
  ck(`[${layout}] shell decodes to an inner map document`, !!inner, inner ? `inner ${inner.length} chars` : "decode failed")

  // ── 1. SELF-CONTAINED: no network reference anywhere in EITHER layer ───────
  const scan = shell + (inner ?? "")
  const urls = [...scan.matchAll(/https?:\/\/[^"'\s\\)]+/g)].map((m) => m[0]).filter((u) => !u.includes("w3.org"))
  // Font/CDN markers that would silently reach the network.
  const cdn = [...scan.matchAll(/(?:cdn|cdnjs|fonts\.googleapis|unpkg|jsdelivr|unpkg\.com)[^"'\s]*/gi)].map((m) => m[0])
  ck(`[${layout}] no external http(s) URL`, urls.length === 0, urls.slice(0, 3))
  ck(`[${layout}] no CDN/font-host reference`, cdn.length === 0, cdn.slice(0, 3))
  ck(`[${layout}] no <script src>`, !/<script[^>]+\bsrc=/i.test(scan), "script src present")
  ck(`[${layout}] no <link rel=stylesheet>`, !/<link[^>]+stylesheet/i.test(scan), "stylesheet link present")
  ck(`[${layout}] no @import in CSS`, !/@import\b/.test(scan), "@import present")

  // ── 2. The `declared` payload matches the JSON answer, field by field ──────
  const payloadMatch = (inner ?? "").match(/<script id="bb-graph-data" type="application\/json">([\s\S]*?)<\/script>/)
  ck(`[${layout}] the inner document embeds its graph payload`, !!payloadMatch, payloadMatch ? "found" : "MISSING")
  if (payloadMatch) {
    let payload: any = null
    try { payload = JSON.parse(payloadMatch[1]) } catch (e: any) { ck(`[${layout}] payload parses as JSON`, false, String(e.message)) }
    if (payload) {
      ck(`[${layout}] payload parses as JSON`, true, "")
      const d = payload.declared ?? {}
      for (const [k, want] of [
        ["totalNodesAvailable", sm.totalNodesAvailable], ["originalNodes", sm.originalNodes],
        ["originalLinks", sm.originalLinks], ["returnedNodes", sm.returnedNodes],
        ["returnedLinks", sm.returnedLinks], ["offset", sm.offset], ["nextOffset", sm.nextOffset],
        ["maxNodes", sm.maxNodes], ["maxLinks", sm.maxLinks], ["truncated", sm.truncated],
      ] as Array<[string, unknown]>) {
        ck(`[${layout}] declared.${k} == JSON summary`, String(d[k]) === String(want), `${d[k]} vs ${want}`)
      }
      ck(`[${layout}] declared.layout == requested layout`, d.layout === layout, d.layout)
      ck(`[${layout}] declared.scope == JSON summary`, d.scope === sm.scope, `${d.scope} vs ${sm.scope}`)
      ck(`[${layout}] declared carries the page block`, !!d.page && String(d.page.returned) === String(sm.returnedNodes), JSON.stringify(d.page ?? null).slice(0, 120))
      ck(`[${layout}] declared states the rule the three counts obey`, typeof d.rule === "string" && d.rule.length > 40, d.rule)
      ck(`[${layout}] payload node array is what the JSON delivered`, (payload.nodes ?? []).length === sm.returnedNodes, `${(payload.nodes ?? []).length} vs ${sm.returnedNodes}`)
      ck(`[${layout}] payload link array is what the JSON delivered`, (payload.links ?? []).length === sm.returnedLinks, `${(payload.links ?? []).length} vs ${sm.returnedLinks}`)
      // Every returned node id must be present, exactly once, so nothing is lost in the artifact.
      const ids = (json.data.nodes as any[]).map((n) => String(n.id))
      const inPayload = new Set((payload.nodes as any[]).map((n: any) => String(n.id)))
      ck(`[${layout}] every returned node id is in the artifact`, ids.every((id) => inPayload.has(id)), ids.filter((id) => !inPayload.has(id)).slice(0, 2))
    }
  }

  // ── 3. data-bb-layout matches the REQUESTED layout ─────────────────────────
  const attr = (inner ?? "").match(/data-bb-layout="([a-z]+)"/)?.[1] ?? null
  const attrShell = shell.match(/data-bb-layout=\\?"([a-z]+)\\?"/)?.[1] ?? null
  ck(`[${layout}] data-bb-layout is declared on the document`, !!attr || !!attrShell, { inner: attr, shell: attrShell })
  ck(`[${layout}] data-bb-layout matches the requested layout`, (attr ?? attrShell) === layout, { inner: attr, shell: attrShell })

  // ── 4. Published region-links API matches what is painted ──────────────────
  // The view publishes `links: regionLinks` on window.__bbView, and that function reads
  // the SAME `lastBundles` the canvas strokes — so what is published cannot be a stale
  // copy. Both halves are asserted rather than the presence of a name.
  const publishes = /links:\s*regionLinks/.test(inner ?? "")
  const sameSource = /function regionLinks\(\)\s*\{[\s\S]{0,500}?lastBundles/.test(inner ?? "")
  ck(`[${layout}] published region links come from the drawn list`, publishes && sameSource, { publishes, sameSource })
  ck(`[${layout}] region links are only claimed by the regions layout`, layout === "force"
    ? /no pods and no region links/.test(inner ?? "")
    : /one dotted region link per region pair/.test(inner ?? ""), layout)
}

const out = { passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok), allPass: checks.every((c) => c.ok) }
writeFileSync("validation/tools/bb_visualize/evidence/html-audit.json", JSON.stringify(out, null, 1))
console.log(JSON.stringify(out, null, 1))
process.exit(out.allPass ? 0 : 1)
