// A short file (4 lines) defined in ANOTHER file than the caller below.
function quadruple(n) {
  return n * 4
}
module.exports = { quadruple }
