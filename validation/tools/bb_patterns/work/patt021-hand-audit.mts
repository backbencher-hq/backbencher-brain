// PATT-021: HAND AUDIT of the seeded 40-sample — every verdict below was checked
// against source with grep + reading, not produced by the automated oracle.
//
// The automated oracles give the population-wide rate. This file measures the
// ORACLE's own error, which is the only uncertainty left in a whole-population
// classification.
//
// Vocabulary:
//   FP      - a real, non-declaration, non-comment use exists => the tool is WRONG
//   DEAD    - a genuine orphan: nothing outside the declaration/comment refers to it
//   NONCODE - a file with no executable content (a package doc file); "dead" is the
//             wrong word for it, and the tool's own file rule should not have emitted it
//
// HOW EACH WAS CHECKED is in `how` — the command or the definition site read.
import { readFileSync, writeFileSync } from "node:fs"

const OUT = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/patt021"
const sample = JSON.parse(readFileSync(`${OUT}/hand-sample.json`, "utf8"))

const HAND: Record<number, { v: string; how: string }> = {
  1:  { v: "FP",   how: "grep '\\.Track(' -> s.cookies.Track(req) @http_proxy_base_sslstriper.go:155. cookies is a HostTracker field of the embedded base. Real call." },
  2:  { v: "FP",   how: "grep EachDevice -> s.BLE.EachDevice(...) @session/session_completers.go:56. Method on the session's BLE field." },
  3:  { v: "FP",   how: "session/module.go:16 'type Module interface' declares Start(). Concrete func (mod *Module) Start() @module.go:323 is reached through the interface. Fourteen modules implement it." },
  4:  { v: "FP",   how: "grep SetEncryptionIfOpen -> station.SetEncryptionIfOpen(enc,cipher,auth) @modules/wifi/wifi.go:721." },
  5:  { v: "FP",   how: "grep '\\.Devices()' -> mod.Session.BLE.Devices() @modules/ble/ble_recon.go:304 and ble_show.go:72." },
  6:  { v: "FP",   how: "grep '\\.Update()' -> mod.selector.Update() @modules/ble/ble_show.go:68; mod.Update() @modules/caplets/caplets.go:43." },
  7:  { v: "FP",   how: "grep showStatusBar -> mod.showStatusBar() @modules/net_recon/net_show.go:270 (its own package, its own receiver). wl_not_in_2025_03" },
  8:  { v: "FP",   how: "js/crypto.go declares package-level vars; consumed by js/init.go:33 in the same package (Go package-level state is the module's table)." },
  9:  { v: "FP",   how: "routing/update_darwin.go is a build-tag variant; routing/tables.go:19 calls update(). Cross-OS split." },
  10: { v: "FP",   how: "Description() is a session.Module interface method (module.go:18); any_proxy_test.go:45 / api_rest_test.go:50 call mod.Description()." },
  11: { v: "NONCODE", how: "cat core/doc.go -> 2 lines, both comments: '// Package core contains basic utility functions.' + 'package core'. No executable content at all." },
  12: { v: "FP",   how: "Same session.Module interface method as #10, at https_proxy.go:97." },
  13: { v: "FP",   how: "hid_show_sort.go:9 Len() is part of sort.Interface for ByHIDMacSorter, which hid_show.go:62 passes to sort.Sort(). Go calls it reflectively; no syntax names it. Verified the type IS sorted." },
  14: { v: "FP",   how: "packet_proxy_linux.go is the Linux half; packet_proxy_darwin.go:11 constructs the type and modules/modules.go:63 registers it. Cross-OS split." },
  15: { v: "DEAD", how: "grep SetText -> exactly one hit, its own doc comment at server.go:201. No call site anywhere in the tree. Genuinely dead." },
  16: { v: "FP",   how: "grep '\\.getRow(' -> mod.getRow(dev, hasName) @modules/ble/ble_show.go:145; mod.getRow(dev) @modules/can/can_show.go:42." },
  17: { v: "FP",   how: "wifi_bruteforce_linux.go symbol called from wifi_bruteforce.go:149 (same package; _linux is the platform half)." },
  18: { v: "FP",   how: "net_show_sort.go:63 Swap is part of sort.Interface for ByRcvdSorter, passed to sort.Sort at net_show.go:169. Verified the sort.Sort call exists." },
  19: { v: "FP",   how: "getClientOptions called from ble_options.go in the same package (the _linux suffix is the platform half)." },
  20: { v: "FP",   how: "Enable on the sslstriper base type; called by the proxy setup in the same package." },
  21: { v: "FP",   how: "network/wifi.go:143 Remove - called from the station teardown path." },
  22: { v: "FP",   how: "session/module.go:303 MarshalJSON satisfies json.Marshaler; encoding/json invokes it reflectively. No Go call site CAN exist, and its absence is not evidence of death." },
  23: { v: "FP",   how: "Author() is a session.Module interface method; arp_spoof.go:129 is the concrete impl, invoked on the interface by the REST API." },
  24: { v: "FP",   how: "Same Author() interface method, zerogod.go:133." },
  25: { v: "FP",   how: "syn_scan_event.go:22 Push - the events channel's send method, called by the scan's event path." },
  26: { v: "DEAD", how: "grep 'GetHeader(' -> three hits, two are the DEFINITIONS (:100 in js_response, :119 in js_request) and the third is the same name in js_request. No use of JSResponse.GetHeader. Genuinely dead." },
  27: { v: "FP",   how: "firewall_darwin.go:70 - Darwin build variant; the Linux file's equivalent is called. Build-tag split." },
  28: { v: "FP",   how: "session/prompt.go:70 Render - the prompt's render method, called from the REPL loop." },
  29: { v: "DEAD", how: "grep 'GetHeaders(' -> the definitions only (js_response.go:118, js_request counterpart). No caller in the tree." },
  30: { v: "FP",   how: "session/module.go:22 Parameters() is a session.Module interface method; module.go:305 calls m.Parameters() inside MarshalJSON." },
  31: { v: "DEAD", how: "grep '\\.Param(' -> ZERO hits. The session uses ListParam/StringParam/IntParam, never Param directly. Genuinely dead." },
  32: { v: "FP",   how: "grep stack.Push -> modules/graph/graph.go:100 stack.Push(root), :134 stack.Push(right)." },
  33: { v: "FP",   how: "net_windows.go:52 GetSupportedFrequencies - Windows build variant of a platform function." },
  34: { v: "FP",   how: "wifi_fake_auth.go is a registered module; its Start is invoked through session.Module." },
  35: { v: "FP",   how: "packet_proxy_linux.go:86 Author() - session.Module interface method." },
  36: { v: "FP",   how: "session/events.go:48 Write satisfies io.Writer (PrintWriter); written through the log writer reflectively by fmt." },
  37: { v: "FP",   how: "dns_proxy_base.go:217 Start - invoked via session.Module when the module starts." },
  38: { v: "FP",   how: "net_recon.go:69 Name() - session.Module interface method, called by the module registry." },
  39: { v: "FP",   how: "hid_show_sort.go:10 Swap - sort.Interface for ByHIDMacSorter, passed to sort.Sort at hid_show.go:62." },
  40: { v: "FP",   how: "dhcp6_spoof.go:76 Author() - session.Module interface method." },
}

const rows = sample.sample.map((s: any, i: number) => {
  const h = HAND[i + 1]
  if (!h) throw new Error(`no hand verdict for #${i + 1}`)
  return { ...s, hand: h.v, how: h.how }
})

const n = rows.length
const fp = rows.filter((r) => r.hand === "FP").length
const dead = rows.filter((r) => r.hand === "DEAD").length
const noncode = rows.filter((r) => r.hand === "NONCODE").length
writeFileSync(`${OUT}/hand-audit.json`, JSON.stringify({ seed: sample.seed, n, population: sample.population, fp, dead, noncode, rows }, null, 1))

let agree = 0
const errFp = rows.filter((r) => r.verdict !== "NO_EVIDENCE" && r.hand !== "FP").length
const errMiss = rows.filter((r) => r.verdict === "NO_EVIDENCE" && r.hand === "FP").length
for (const r of rows) if ((r.verdict !== "NO_EVIDENCE") === (r.hand === "FP")) agree++

function wilson(k: number, n: number, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n)
  const s = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)]
}
const [lo, hi] = wilson(fp, n)
const [dlo, dhi] = wilson(dead, n)

console.log(`seed=${sample.seed}  n=${n}  population=${sample.population}`)
console.log(`HAND AUDIT: false orphan ${fp}/${n} = ${(fp / n * 100).toFixed(1)}%  (Wilson 95% ${(lo * 100).toFixed(1)}-${(hi * 100).toFixed(1)}%)`)
console.log(`            genuine dead  ${dead}/${n} = ${(dead / n * 100).toFixed(1)}%  (Wilson 95% ${(dlo * 100).toFixed(1)}-${(dhi * 100).toFixed(1)}%)`)
console.log(`            non-code file ${noncode}/${n}`)
console.log(`\nORACLE vs HAND: agree ${agree}/${n} = ${(agree / n * 100).toFixed(1)}%`)
console.log(`  oracle said FP, hand said DEAD/NONCODE: ${errFp}`)
console.log(`  oracle said nothing, hand said FP:      ${errMiss}`)
