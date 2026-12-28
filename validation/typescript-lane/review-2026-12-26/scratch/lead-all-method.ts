const { normalizeBridgeMethod, routeContractKey, routeKeyMatches } = await import("../../../../src/ast/bridge-contract")
console.log("normalize ALL:", normalizeBridgeMethod("ALL"), "ANY:", normalizeBridgeMethod("ANY"), "*:", normalizeBridgeMethod("*"))
const dk = routeContractKey("all", "/api/x")!
const rk = routeContractKey("GET", "/api/x")!
console.log("keys", dk, "|", rk, "match:", routeKeyMatches(dk, rk))
const dk2 = routeContractKey("ALL", "/api/x")!
console.log("keys2", dk2, "match:", routeKeyMatches(dk2, rk))
