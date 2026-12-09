// Statements below are at MODULE LEVEL -> edges have source_symbol_id = NULL,
// with line numbers meaningful ONLY against THIS file. The callee lives in
// lib.math.cjs, which is only 5 lines long, so citing this file's line number
// against the callee's file lands OUTSIDE it.
const { quadruple } = require('./lib.math.cjs')

const P1 = 1
const P2 = 2
const P3 = 3
const P4 = 4
const P5 = 5
const P6 = 6

const ANSWER = quadruple(P1 + P2 + P3 + P4 + P5 + P6)

module.exports = { ANSWER }
