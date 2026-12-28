// FALSIFIABLE GATE for HTTP-CONTRACT ROUTE LINKING.
//
// Twenty-four client calls a human would say hit a route in a Flask-and-Express project,
// plus negative cases asserting a CLIENT call is never a route DEFINITION.
// (grown from 12 by JA-B05/JA-B06: router.route chain, mounted router prefix, Fastify
// object form, and the got/ofetch/$fetch/superagent/request/window.location clients.)
// Before the fixes, 0 of 12 reached the HANDLER (the 5 links that existed all landed on
// the Flask module symbol), because:
//   · parametrized routes never matched (Flask <int:uid>, Express :id, JS ${id} holes);
//   · client URLs had to be bare literals (absolute URLs, base + literal, template bases);
//   · module-level registrations belonged to no symbol body;
//   · edges targeted the FILE, not the handler.
//
// This gate indexes the fixture through the REAL CLI and asserts each client function
// links to its HANDLER symbol. It reports the linked count as a number per release.
//
// Run: npx tsx validation/cross-language-fixtures/routes/verify.mts
// Exit: 0 = all 22 cases reach their handler.
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")

const CASES: ReadonlyArray<{ label: string; client: string; handler: string }> = [
  { label: "fetch('/api/a')", client: "loadA", handler: "get_a" },
  { label: "fetch(`/api/a`)", client: "loadABacktick", handler: "get_a" },
  { label: "fetch('http://localhost:5000/api/a')", client: "loadAAbsolute", handler: "get_a" },
  { label: "fetch(BASE + '/api/a')", client: "loadABase", handler: "get_a" },
  { label: "fetch(`${BASE}/api/a`)", client: "loadATemplate", handler: "get_a" },
  { label: "axios.get('/api/b')", client: "loadB", handler: "get_b" },
  { label: "api.get('/api/b') axios instance", client: "loadBInstance", handler: "get_b" },
  { label: "fetch('/api/users/5') -> Flask <int:uid>", client: "loadUsers5", handler: "get_user" },
  { label: "fetch(`/api/users/${id}`) -> Flask <int:uid>", client: "loadUsersTemplate", handler: "get_user" },
  { label: "fetch('/api/users/1') -> Express :id", client: "loadUser1", handler: "getUser" },
  { label: "fetch('/api/b') -> route inside a function", client: "loadB2", handler: "registerRoutes" },
  { label: "fetch('/api/items') -> module-level Express route", client: "loadItems", handler: "listItems" },
  { label: "fetch('/api/mw') -> middleware chain takes the LAST handler, not auth", client: "loadMw", handler: "middlewareHandler" },
  { label: "fetch('/api/chained') -> router.route(name).get(handler) chain", client: "loadChained", handler: "chainedHandler" },
  { label: "fetch('/api2/mounted') -> app.use('/api2', router) + router.get('/mounted', h)", client: "loadMounted", handler: "mountedHandler" },
  { label: "fetch('/fastify/obj') -> fastify.route({ method, url, handler })", client: "loadFastifyObj", handler: "fastifyObjHandler" },
  { label: "got.get('/api/a') -> Node client vocabulary", client: "loadGot", handler: "get_a" },
  { label: "ofetch('/api/a') -> Node client vocabulary", client: "loadOfetch", handler: "get_a" },
  { label: "$fetch('/api/a') -> Nuxt client vocabulary", client: "loadDollarFetch", handler: "get_a" },
  { label: "superagent.get('/api/a') -> Node client vocabulary", client: "loadSuperagent", handler: "get_a" },
  { label: "request.get('/api/a') -> Node client vocabulary", client: "loadRequest", handler: "get_a" },
  { label: "window.location = '/api/a' -> navigation request", client: "loadLocation", handler: "get_a" },
  { label: "api.get('/api/a') js client-instance request", client: "loadAFromJsClient", handler: "get_a" },
  { label: "requests.get('/api/items') py client -> JS route", client: "go_items", handler: "listItems" },
  { label: "requests.get('/api/next/users') py client -> Next.js app-router route.ts GET", client: "go_next_users", handler: "GET" },
  { label: "requests.get('/api/svelte/users/7') py client -> SvelteKit +server.ts GET [id]", client: "go_svelte_user", handler: "GET" },
  { label: "UserPage.vue <script> fetch() -> Flask /api/users/<int:uid>", client: "loadVueUser", handler: "get_user" },
]

// NEGATIVE CASES: a client call is a REQUEST, never a route DEFINITION. `api.get(...)` was
// in the DEFINIITONS receiver list in the first JA-B05 cut and paired the Python client
// with the JavaScript client (a python→javascript hand-off from one HTTP client to
// another). Each pair here must produce NO http-contract row.
const FORBIDDEN: ReadonlyArray<{ from: string; to: string; why: string }> = [
  { from: "go_items", to: "loadAFromJsClient", why: "python client -> js client (client call must not be a route definition)" },
  { from: "loadA", to: "loadAFromJsClient", why: "fetch client -> js client (client call must not be a route definition)" },
]

const main = async (): Promise<void> => {
  const work = mkdtempSync(join(tmpdir(), "bb-routes-fixture-"))
  cpSync(HERE, work, { recursive: true, filter: (src) => !src.includes("verify.mts") })
  const dataDir = join(work, ".bbdata")
  mkdirSync(dataDir, { recursive: true })

  const tsx = join(ROOT, "node_modules", ".bin", "tsx")
  execFileSync(tsx, [join(ROOT, "src/cli/index.ts"), "index", ".", "--force"], {
    cwd: work,
    encoding: "utf8",
    env: { ...process.env, BB_DATA_DIR: dataDir, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })

  const { getProjectId } = await import(join(ROOT, "src/util/project-id.ts"))
  const projectId = (getProjectId as (p: string) => string)(work)
  process.env.BB_DATA_DIR = dataDir
  const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
  const raw: any = await (BrainDatabase as any).getRawInstance(projectId)
  // The gate checks BOTH planes: the legacy synthetic rows (brain_relationship) and the
  // two-plane model's stored links (brain_bridge_link joined to its two facts). The
  // legacy writer is retired by default once the new plane covers the fixture, so a gate
  // that read only `brain_relationship` would report 0/24 on a correct two-plane store.
  const rows = raw
    .prepare(
      `SELECT ss.name AS src, ts.name AS tgt
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.bridge_mechanism = 'http-contract'`,
    )
    .all() as Array<{ src: string; tgt: string }>

  const byClient = new Map<string, Set<string>>()
  for (const r of rows) {
    if (!byClient.has(r.src)) byClient.set(r.src, new Set())
    byClient.get(r.src)!.add(r.tgt)
  }
  // New plane: link's define fact names the handler (to_name), request fact names the
  // client (from_name). Read only when the bridge tables exist.
  let linkRows: Array<{ src: string; tgt: string }> = []
  try {
    linkRows = raw
      .prepare(
        `SELECT rf.from_name AS src, df.to_name AS tgt
           FROM brain_bridge_link l
           JOIN brain_bridge_fact df ON df.id = l.define_fact_id AND df.role = 'defines'
           JOIN brain_bridge_fact rf ON rf.id = l.request_fact_id AND rf.role = 'requests'
          WHERE l.mechanism = 'http-contract'`,
      )
      .all() as Array<{ src: string; tgt: string }>
  } catch { linkRows = [] }
  for (const r of linkRows) {
    if (!byClient.has(r.src)) byClient.set(r.src, new Set())
    byClient.get(r.src)!.add(r.tgt)
  }
  console.log(`  (new-plane http-contract links: ${linkRows.length})`)

  let linked = 0
  for (const c of CASES) {
    const targets = byClient.get(c.client) ?? new Set<string>()
    const hit = targets.has(c.handler)
    if (hit) linked++
    console.log(`  ${hit ? "ok:   " : "FAIL: "}${c.label} -> ${c.handler} (rows: ${[...targets].join(",") || "none"})`)
  }
  let forbidden = 0
  for (const f of FORBIDDEN) {
    const targets = byClient.get(f.from) ?? new Set<string>()
    const hit = targets.has(f.to)
    if (hit) forbidden++
    console.log(`  ${hit ? "FAIL: " : "ok:   "}no client-as-definition row ${f.from} -> ${f.to} (${f.why})`)
  }
  console.log(`\nroutes: ${linked}/${CASES.length} client calls linked to their handler`)
  if (linked !== CASES.length) {
    console.log(`FAILURES: ${CASES.length - linked} of ${CASES.length} cases did not link`)
    process.exitCode = 1
  }
  if (forbidden > 0) {
    console.log(`FAILURES: ${forbidden} forbidden client-as-definition row(s)`)
    process.exitCode = 1
  }
  rmSync(work, { recursive: true, force: true })
}

await main()
