// Tiny safe arithmetic evaluator for metric formulas.
// Supports + - * / ( ) and single/multi-letter variables bound to numbers.
// No eval / Function — a hand-written recursive-descent parser.
function evaluateFormula(expr, vars) {
  let i = 0;
  const s = String(expr);
  function skip() { while (i < s.length && s[i] === ' ') i++; }
  function parseExpr() {
    let v = parseTerm();
    for (;;) {
      skip();
      const op = s[i];
      if (op === '+' || op === '-') { i++; const r = parseTerm(); v = op === '+' ? v + r : v - r; }
      else return v;
    }
  }
  function parseTerm() {
    let v = parseFactor();
    for (;;) {
      skip();
      const op = s[i];
      if (op === '*' || op === '/') { i++; const r = parseFactor(); v = op === '*' ? v * r : v / r; }
      else return v;
    }
  }
  function parseFactor() {
    skip();
    if (s[i] === '(') { i++; const v = parseExpr(); skip(); if (s[i] === ')') i++; return v; }
    if (s[i] === '-') { i++; return -parseFactor(); }
    // number
    let m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
    if (m) { i += m[0].length; return parseFloat(m[0]); }
    // variable name
    m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
    if (m) { i += m[0].length; const val = Number(vars[m[0]]); return Number.isFinite(val) ? val : 0; }
    throw new Error('Bad formula token at ' + i);
  }
  const result = parseExpr();
  if (!Number.isFinite(result)) return null; // e.g. divide by zero
  return result;
}

// Map a computed value to a 0-4 band using [min,max) rows. Returns null if no match.
function bandForValue(value, bands) {
  for (const b of bands) {
    const okLow = b.min_value === null || value >= Number(b.min_value);
    const okHigh = b.max_value === null || value < Number(b.max_value);
    if (okLow && okHigh) return b.band;
  }
  return null;
}

module.exports = { evaluateFormula, bandForValue };
