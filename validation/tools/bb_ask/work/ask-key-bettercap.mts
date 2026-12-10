// THE ANSWER KEY — bettercap, derived FROM THE INDEX, never from memory.
//
// WHY THIS FILE IS A PROGRAM AND NOT A JSON LITERAL. RESEARCH-FINAL §4 records THREE
// findings the Lead had to retract because the "expected files" were hand-written from
// memory instead of read from the index. Every expectation below is therefore RESOLVED
// at load time against `brain_symbol` JOIN `brain_file` on the read-only copy, and the
// program REFUSES to run if an anchor is not what the key claims:
//
//   · the anchor symbol must exist in the index (name lookup),
//   · it must live in the expected file,
//   · it must be SINGLE-COPY — exactly one file holds that name — so "the right file"
//     is unambiguous and a different file cannot be defended as "also correct",
//   · it must be EMBEDDED in the compared model space, because an anchor that has no
//     vector can never be returned by the vector route and would silently cap the
//     measurable ceiling at 0.
//
// An anchor that fails any of those checks ABORTS the run. A key that quietly
// contains unreachable anchors would manufacture a low hit rate and blame the tool.
//
// Run:
//   export BB_DATA_DIR=<repo>/.bbdata-readonly BB_NO_AUTO_REFRESH=1
//   npx tsx validation/tools/bb_ask/work/ask-key-bettercap.mts            # verify key
//   npx tsx validation/tools/bb_ask/work/ask-key-bettercap.mts --json     # verify + emit
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const DB_DIR = process.env.BB_DATA_DIR ?? path.join(REPO, ".bbdata-readonly")
export const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
export const CORPUS_ROOT = "<corpus-root>/bettercap"
/** The model space the shipped provider resolves to; the scan compares ONLY this one. */
export const MODEL = "nvidia/nemotron-3.5-embed-8b"
export const DIMENSION = 4096

/** One question, the file that implements the behaviour, and the anchor that proves it. */
export type KeyEntry = {
  q: string
  /** The one file whose code answers this question. */
  expect: string
  /** The single-copy symbol that lives in `expect` and names the behaviour. */
  anchor: string
}

/**
 * EIGHTEEN QUESTIONS. Each is phrased the way a developer who has never read bettercap
 * would ask — no symbol names, no file names, no directory hints. The anchor is the
 * symbol an answer would have to point at to be useful, and it is single-copy, so
 * "correct file" has exactly one meaning.
 */
export const KEY: KeyEntry[] = [
  { q: "how does the HTTP proxy downgrade HTTPS links to plain HTTP", anchor: "stripURL", expect: "modules/http_proxy/http_proxy_base_sslstriper.go" },
  { q: "how are cookies remembered per host while stripping TLS", anchor: "CookieTracker", expect: "modules/http_proxy/http_proxy_base_cookietracker.go" },
  { q: "how does the proxy map a stripped domain back to its original hostname", anchor: "HostTracker", expect: "modules/http_proxy/http_proxy_base_hosttracker.go" },
  { q: "how does the wifi module hop between channels", anchor: "channelHopper", expect: "modules/wifi/wifi_hopping.go" },
  { q: "what events are emitted when a client associates with an access point", anchor: "ClientEvent", expect: "modules/wifi/wifi_events.go" },
  { q: "how are zerogod services advertised so they can be discovered", anchor: "Advertiser", expect: "modules/zerogod/zerogod_advertise.go" },
  { q: "how is an OBD2 PID resolved to a human readable name", anchor: "lookupPID", expect: "modules/can/can_obd2_pid_request.go" },
  { q: "how is a wifi deauthentication frame built", anchor: "NewDot11Deauth", expect: "packets/dot11.go" },
  { q: "how is the encryption type read out of a beacon frame", anchor: "Dot11ParseEncryption", expect: "packets/dot11.go" },
  { q: "how are spoofing host entries loaded from a hosts file", anchor: "HostsFromFile", expect: "modules/dns_spoof/dns_spoof_hosts.go" },
  { q: "how is the keyboard layout chosen for a ducky script language", anchor: "KeyMapFor", expect: "modules/hid/keymaps.go" },
  { q: "how is a DBC file compiled into a CAN database", anchor: "dbcCompile", expect: "modules/can/can_dbc_compile.go" },
  { q: "how does the SYN port scanner distribute work across workers", anchor: "scanWorker", expect: "modules/syn_scan/syn_scan.go" },
  { q: "how are session events streamed to a websocket client", anchor: "streamWriter", expect: "modules/api_rest/api_rest_ws.go" },
  { q: "how does the ticker module run commands on a repeating period", anchor: "createNamed", expect: "modules/ticker/ticker.go" },
  { q: "how is the current session saved to a recording file", anchor: "recordState", expect: "modules/api_rest/api_rest_record.go" },
  { q: "how is an incoming CAN frame matched against the loaded database", anchor: "MessageById", expect: "modules/can/can_dbc.go" },
  { q: "how are modules registered into a new session", anchor: "LoadModules", expect: "modules/modules.go" },
]

const sql = (q: string): string[][] => {
  const db = path.join(DB_DIR, "projects", PROJECT_ID, "brain.db")
  const out = execFileSync("sqlite3", [`file:${db}?mode=ro`, "-separator", "\u001f", q], { encoding: "utf8" })
  return out.split("\n").filter((l) => l.length > 0).map((l) => l.split("\u001f"))
}

export type VerifiedKey = KeyEntry & {
  /** How many DISTINCT files hold `anchor`. Must be 1. */
  copies: number
  /** Is the anchor's vector present in the compared model space? Must be true. */
  embedded: boolean
  symbolType: string
}

export function verifyKey(): VerifiedKey[] {
  const problems: string[] = []
  const out: VerifiedKey[] = []
  for (const e of KEY) {
    const rows = sql(
      `SELECT (SELECT COUNT(DISTINCT file_id) FROM brain_symbol WHERE name='${e.anchor}'),` +
        ` (SELECT COUNT(*) FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id=e.entity_id WHERE s.name='${e.anchor}' AND e.embedding_model='${MODEL}'),` +
        ` (SELECT symbol_type FROM brain_symbol WHERE name='${e.anchor}' LIMIT 1),` +
        ` (SELECT GROUP_CONCAT(DISTINCT f.relative_path) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.name='${e.anchor}');`,
    )
    if (rows.length === 0 || rows[0].length < 4) {
      problems.push(`${e.anchor}: no index row at all — the anchor does not exist`)
      continue
    }
    const [copiesS, embS, symbolType, paths] = rows[0]
    const copies = Number(copiesS)
    const embedded = Number(embS) > 0
    if (copies !== 1) problems.push(`${e.anchor}: ${copies} files hold this name — NOT single-copy, "correct file" is ambiguous (${paths})`)
    if (!embedded) problems.push(`${e.anchor}: no vector in ${MODEL} — unreachable by the vector route, so it cannot be used as an anchor`)
    if (copies === 1 && paths !== e.expect) problems.push(`${e.anchor}: index says file "${paths}", key claims "${e.expect}"`)
    if (!existsSync(path.join(CORPUS_ROOT, e.expect))) problems.push(`${e.expect}: expected file is not on disk at ${CORPUS_ROOT}`);
    out.push({ ...e, copies, embedded, symbolType })
  }
  if (problems.length > 0) {
    console.error(`ANSWER KEY INVALID — ${problems.length} problem(s). Refusing to measure against it:`)
    for (const p of problems) console.error(`  · ${p}`)
    process.exit(2)
  }
  return out
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const verified = verifyKey()
  if (process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify(verified, null, 2))
  } else {
    console.log(`ANSWER KEY VERIFIED — ${verified.length} questions, every anchor single-copy, embedded and on disk.\n`)
    console.log(`corpus   ${CORPUS_ROOT}  (projectId ${PROJECT_ID})`)
    console.log(`model    ${MODEL} @ ${DIMENSION}\n`)
    console.log("| # | question | expected file (from the index) | anchor | kind | copies | embedded |")
    console.log("|---|---|---|---|---|---|---|")
    verified.forEach((e, i) => {
      console.log(`| ${i + 1} | ${e.q} | \`${e.expect}\` | \`${e.anchor}\` | ${e.symbolType} | ${e.copies} | ${e.embedded ? "yes" : "NO"} |`)
    })
  }
}
