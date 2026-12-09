// MODULE-LEVEL code: the statements below live outside any declared symbol, so
// the analyzer emits edges whose SOURCE is the file itself and whose
// source_symbol_id is NULL. This is the shape that produced a blank-line citation.
const { helper } = require('./lib.helper.cjs')

const COMPUTED = helper(21)
const SECOND = helper(COMPUTED)

module.exports = { COMPUTED, SECOND }
