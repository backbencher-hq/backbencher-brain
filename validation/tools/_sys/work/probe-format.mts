import { createRequire } from "node:module"
console.log("import.meta.url:", import.meta.url.slice(-30))
try { console.log("require available:", typeof createRequire(import.meta.url)) } catch (e) { console.log("no require") }
