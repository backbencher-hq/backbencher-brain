// MODULE-LEVEL consumer: every statement here is OUTSIDE any declared symbol, so
// the analyzer emits edges with source_symbol_id = NULL and line numbers that are
// meaningful ONLY against THIS file. Documenting the callee must never borrow this
// line number onto the callee's own file.
const { helper } = require('./lib.helper.cjs')

// padding so the call lands on a line number the callee's file does not have
const A = 1
const B = 2
const C = 3
const D = 4
const E = 5
const F = 6

const RESULT = helper(
  A + B + C + D + E + F
)

module.exports = { RESULT }
