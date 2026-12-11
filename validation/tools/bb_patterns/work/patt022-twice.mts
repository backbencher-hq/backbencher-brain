// PATT-022: is the orphan engine run TWICE per handler call?
//
// The engine writes a stable side effect we can count without editing it: the
// summary.budget.phaseMs of whichever instance the handler used. To count INVOCATIONS
// we monkeypatch the module export BEFORE tools.ts imports it. tools.ts does
// `await import("../intelligence/patterns/orphans")` lazily, so patching the module
// namespace object first makes the fleet call land on our wrapper.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const mod: any = await import("../../../../src/intelligence/patterns/orphans")
const real = realDetectOrphans
function wrap() {}
console.log("module keys:", Object.keys(await import("../../../../src/intelligence/patterns/orphans")).filter((k) => k.includes("detect")).join(","))
