// The other half of the collision. Nothing imports this file and nothing names it; it simply
// declares a `handler` with the same name as one in main.ts. A name-only resolver binds
// across the language boundary here, which is the defect.
function handler(arg) {
  return `js:${arg}`
}

module.exports = { handler }
