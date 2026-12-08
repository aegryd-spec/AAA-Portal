import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

// Mirror of the server's safe evaluator, for the live test.
function evalFormula(expr, vars) {
  let i = 0; const s = String(expr || '');
  const skip = () => { while (s[i] === ' ') i++; };
  function pExpr() { let v = pTerm(); for (;;) { skip(); const o = s[i]; if (o === '+' || o === '-') { i++; const r = pTerm(); v = o === '+' ? v + r : v - r; } else return v; } }
  function pTerm() { let v = pFac(); for (;;) { skip(); const o = s[i]; if (o === '*' || o === '/') { i++; const r = pFac(); v = o === '*' ? v * r : v / r; } else return v; } }
  function pFac() { skip(); if (s[i] === '(') { i++; const v = pExpr(); skip(); if (s[i] === ')') i++; return v; } if (s[i] === '-') { i++; return -pFac(); } let m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i)); if (m) { i += m[0].length; return parseFloat(m[0]); } m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i)); if (m) { i += m[0].length; const val = Number(vars[m[0]]); return Number.isFinite(val) ? val : 0; } throw new Error('bad'); }
  try { const r = pExpr(); return Number.isFinite(r) ? r : null; } catch { return null; }
}

const EMPTY_BANDS = [4, 3, 2, 1, 0].map((band) => ({ band, min_value: '', max_value: '' }));

export default function FormulaBuilder() {
  const [tree, setTree] = useState([]);
  const [metricId, setMetricId] = useState('');
  const [valueLabel, setValueLabel] = useState('');
  const [unit, setUnit] = useState('%');
  const [formula, setFormula] = useState('a / b * 100');
  const [inputs, setInputs] = useState([{ var: 'a', code: '', label: '' }, { var: 'b', code: '', label: '' }]);
  const [bands, setBands] = useState(EMPTY_BANDS);
  const [testVals, setTestVals] = useState({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.criteriaTree().then(setTree); }, []);

  const metrics = useMemo(() => {
    const out = [];
    tree.forEach((c) => c.key_indicators.forEach((ki) => ki.metrics.forEach((m) => out.push(m))));
    return out.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [tree]);

  const metric = metrics.find((m) => m.id === metricId);

  // When a metric is picked, load its existing config.
  useEffect(() => {
    if (!metric) return;
    setValueLabel(metric.value_label || metric.statement || '');
    setUnit(metric.formula_unit || '%');
    setFormula(metric.formula_expr || '');
    setInputs(metric.inputs && metric.inputs.length
      ? metric.inputs.map((i) => ({ var: i.var, code: i.code || '', label: i.label }))
      : [{ var: 'a', code: '', label: '' }, { var: 'b', code: '', label: '' }]);
    setBands(metric.bands && metric.bands.length
      ? [4, 3, 2, 1, 0].map((b) => { const f = metric.bands.find((x) => x.band === b); return { band: b, min_value: f?.min_value ?? '', max_value: f?.max_value ?? '' }; })
      : EMPTY_BANDS);
    setTestVals({}); setMsg(''); setError('');
  }, [metricId]); // eslint-disable-line

  const preview = useMemo(() => {
    const vars = {};
    inputs.forEach((inp) => { vars[inp.var] = Number(testVals[inp.var]) || 0; });
    const value = evalFormula(formula, vars);
    let band = null;
    if (value !== null) {
      for (const b of bands) {
        const lo = b.min_value === '' ? -Infinity : Number(b.min_value);
        const hi = b.max_value === '' ? Infinity : Number(b.max_value);
        if (value >= lo && value < hi) { band = b.band; break; }
      }
    }
    return { value, band };
  }, [formula, inputs, bands, testVals]);

  // Variables referenced in the formula that aren't defined as inputs.
  const definedVars = new Set(inputs.map((i) => (i.var || '').trim()).filter(Boolean));
  const undefinedVars = useMemo(() => {
    const tokens = String(formula || '').match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
    return [...new Set(tokens)].filter((t) => !definedVars.has(t));
  }, [formula, inputs]); // eslint-disable-line
  const dupVars = useMemo(() => {
    const seen = {}; const dups = [];
    inputs.forEach((i) => { const v = (i.var || '').trim(); if (!v) return; seen[v] = (seen[v] || 0) + 1; if (seen[v] === 2) dups.push(v); });
    return dups;
  }, [inputs]);
  const blocked = undefinedVars.length > 0 || dupVars.length > 0 || !String(formula || '').trim();

  function setInput(idx, field, val) { setInputs(inputs.map((x, i) => (i === idx ? { ...x, [field]: val } : x))); }
  function addInput() { const next = String.fromCharCode(97 + inputs.length); setInputs([...inputs, { var: next, code: '', label: '' }]); }
  function removeInput(idx) { setInputs(inputs.filter((_, i) => i !== idx)); }
  function setBand(idx, field, val) { setBands(bands.map((x, i) => (i === idx ? { ...x, [field]: val } : x))); }

  async function save() {
    if (!metricId || blocked) return;
    setSaving(true); setMsg(''); setError('');
    try {
      await api.saveFormula(metricId, { formula_expr: formula, formula_unit: unit, value_label: valueLabel, inputs, bands });
      setMsg('Saved. Departments entering data for this metric will now see auto-calculation.');
      api.criteriaTree().then(setTree);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  async function clearFormula() {
    if (!metricId) return;
    if (!window.confirm('Remove the formula from this metric? It becomes a manual/narrative metric again — departments will type a response and self-score instead of entering data.')) return;
    setSaving(true); setMsg(''); setError('');
    try {
      await api.saveFormula(metricId, { formula_expr: '', formula_unit: '', value_label: valueLabel, inputs: [], bands: [] });
      setFormula(''); setInputs([]); setBands(EMPTY_BANDS); setTestVals({});
      setMsg('Formula removed. This metric is now manual.');
      api.criteriaTree().then(setTree);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  return (
    <div>
      <div className="page-kicker">Master data</div>
      <h1 className="page-title">Formula Builder</h1>
      <p className="muted" style={{ marginBottom: 18 }}>
        Define how a quantitative metric is calculated: its inputs, the formula, and the band thresholds.
        Departments then enter the raw data and the score is computed automatically — no SQL needed.
      </p>

      <div className="filterbar">
        <div className="fld" style={{ minWidth: 420 }}>
          <label>Metric</label>
          <select value={metricId} onChange={(e) => setMetricId(e.target.value)}>
            <option value="">Select a metric…</option>
            {metrics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} [{m.metric_type}] {m.formula_expr ? '✓ formula set' : ''} — {(m.statement || '').slice(0, 60)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {msg && <div className="assign-msg" style={{ marginBottom: 14 }}>{msg}</div>}

      {metric && (
        <>
          <div className="card">
            <div className="card-title">1 · What the metric measures</div>
            <div className="grid-2" style={{ marginTop: 10 }}>
              <div>
                <label>Value label (what the result represents)</label>
                <input value={valueLabel} onChange={(e) => setValueLabel(e.target.value)} placeholder="e.g. Percentage of new courses" />
              </div>
              <div>
                <label>Unit</label>
                <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                  <option value="%">Percentage (%)</option>
                  <option value="count">Count / number</option>
                  <option value="ratio">Ratio</option>
                </select>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">2 · Inputs (the data points a department enters)</div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>Each input has a short variable (a, b, c…) used in the formula, an optional manual code, and a label.</p>
            {inputs.map((inp, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                <input value={inp.var} onChange={(e) => setInput(idx, 'var', e.target.value)} placeholder="a" style={{ width: 54, marginBottom: 0 }} />
                <input value={inp.code} onChange={(e) => setInput(idx, 'code', e.target.value)} placeholder="1.2.1.1" style={{ width: 110, marginBottom: 0 }} />
                <input value={inp.label} onChange={(e) => setInput(idx, 'label', e.target.value)} placeholder="Label shown to the department" style={{ flex: 1, marginBottom: 0 }} />
                <button className="btn secondary" style={{ padding: '7px 11px' }} onClick={() => removeInput(idx)}>✕</button>
              </div>
            ))}
            <button className="btn secondary" style={{ marginTop: 10 }} onClick={addInput}>+ Add input</button>
          </div>

          <div className="card">
            <div className="card-title">3 · Formula</div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>Use the variables above with + − × ÷ and parentheses. Example: <code>a / b * 100</code></p>
            <input value={formula} onChange={(e) => setFormula(e.target.value)} placeholder="a / b * 100" style={{ fontFamily: 'var(--mono)', maxWidth: 340, marginTop: 6 }} />
            {undefinedVars.length > 0 && (
              <div className="warn-banner">
                ⚠ The formula uses {undefinedVars.length > 1 ? 'variables' : 'a variable'} not defined as
                {' '}{undefinedVars.length > 1 ? 'inputs' : 'an input'}: <strong>{undefinedVars.join(', ')}</strong>.
                Add {undefinedVars.length > 1 ? 'them' : 'it'} in step 2, or fix the formula.
              </div>
            )}
            {dupVars.length > 0 && (
              <div className="warn-banner">⚠ Duplicate input variable(s): <strong>{dupVars.join(', ')}</strong>. Each variable must be unique.</div>
            )}
          </div>

          <div className="card">
            <div className="card-title">4 · Band thresholds (value → 0–4 score)</div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>A value is scored with the band whose range it falls in: min ≤ value &lt; max. Leave a cell blank for open-ended.</p>
            <table style={{ width: '100%', marginTop: 8, borderCollapse: 'collapse' }}>
              <thead><tr style={{ textAlign: 'left', fontSize: 12, color: 'var(--ink-soft)' }}>
                <th style={{ padding: '4px 8px' }}>Band</th><th>Min (≥)</th><th>Max (&lt;)</th></tr></thead>
              <tbody>
                {bands.map((b, idx) => (
                  <tr key={b.band}>
                    <td style={{ padding: '4px 8px', fontWeight: 700 }}>{b.band}</td>
                    <td><input type="number" step="any" value={b.min_value} onChange={(e) => setBand(idx, 'min_value', e.target.value)} placeholder="—" style={{ width: 120, marginBottom: 4 }} /></td>
                    <td><input type="number" step="any" value={b.max_value} onChange={(e) => setBand(idx, 'max_value', e.target.value)} placeholder="—" style={{ width: 120, marginBottom: 4 }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card" style={{ background: '#F7FAFF', borderLeft: '4px solid var(--navy-2)' }}>
            <div className="card-title">5 · Test it</div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
              {inputs.map((inp) => (
                <div key={inp.var} style={{ minWidth: 120 }}>
                  <label>{inp.var}</label>
                  <input type="number" value={testVals[inp.var] ?? ''} onChange={(e) => setTestVals({ ...testVals, [inp.var]: e.target.value })} placeholder="0" />
                </div>
              ))}
            </div>
            <div className="computed" style={{ borderTop: '1px dashed var(--line)' }}>
              <div><span className="muted">Computed value</span><div className="computed-val">{preview.value !== null ? `${Math.round(preview.value * 100) / 100}${unit === '%' ? ' %' : ''}` : '—'}</div></div>
              <div><span className="muted">Band (0–4)</span><div className="computed-band">{preview.band !== null ? preview.band : '—'}</div></div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="btn seal" onClick={save} disabled={saving || blocked} style={{ padding: '11px 22px' }}
              title={blocked ? 'Fix the warnings above before saving' : undefined}>
              {saving ? 'Saving…' : 'Save formula configuration'}
            </button>
            {metric.formula_expr && (
              <button className="btn alert" onClick={clearFormula} disabled={saving} style={{ padding: '11px 18px' }}>
                Clear formula (make manual)
              </button>
            )}
            {blocked && !saving && (
              <span className="muted" style={{ fontSize: 12.5 }}>
                {!String(formula || '').trim() ? 'Enter a formula to enable saving.' : 'Resolve the warnings above to save.'}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
