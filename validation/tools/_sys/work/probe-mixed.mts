// Does the SAME tsx process blow up if it never loads bb's engine? (control for
// "tsx alone cannot be the cause")
import { parseForSafety } from "../../../../src/ast/safety-primitives"
console.log("engine imported")
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
console.log(`after-import rss=${rss()}MB`)
