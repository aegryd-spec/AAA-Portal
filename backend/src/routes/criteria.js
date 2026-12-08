const express = require('express');
const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
const TEMPLATE_DIR = path.join(__dirname, '..', '..', 'templates');

// Full nested tree: Criteria -> Key Indicators -> Metrics (+ benchmark bands + required documents)
router.get('/', requireAuth, async (req, res) => {
  const { rows: criteria } = await pool.query('SELECT * FROM criteria ORDER BY sort_order');
  const { rows: kis } = await pool.query('SELECT * FROM key_indicators ORDER BY sort_order');
  const { rows: metrics } = await pool.query('SELECT * FROM metrics ORDER BY code');
  const { rows: benchmarks } = await pool.query('SELECT * FROM metric_benchmarks ORDER BY band DESC');
  const { rows: docs } = await pool.query('SELECT * FROM metric_documents ORDER BY sort_order');
  const { rows: inputs } = await pool.query('SELECT * FROM metric_inputs ORDER BY sort_order');
  const { rows: bands } = await pool.query('SELECT * FROM metric_bands ORDER BY band DESC');

  const metricsByKi = {};
  for (const m of metrics) {
    m.benchmarks = benchmarks.filter((b) => b.metric_id === m.id);
    m.documents = docs.filter((d) => d.metric_id === m.id);
    m.inputs = inputs.filter((x) => x.metric_id === m.id);
    m.bands = bands.filter((x) => x.metric_id === m.id);
    (metricsByKi[m.key_indicator_id] ||= []).push(m);
  }
  const kisByCriterion = {};
  for (const ki of kis) {
    ki.metrics = metricsByKi[ki.id] || [];
    (kisByCriterion[ki.criterion_id] ||= []).push(ki);
  }
  const tree = criteria.map((c) => ({ ...c, key_indicators: kisByCriterion[c.id] || [] }));
  res.json(tree);
});

// Save a metric's formula configuration (inputs, formula, band thresholds).
// Lets the University IQAC / Super Admin define auto-calculation without SQL.
router.put('/metrics/:id/formula', requireAuth, requireRole('super_admin', 'iqac'), async (req, res) => {
  const { id } = req.params;
  const { formula_expr, formula_unit, value_label, inputs = [], bands = [] } = req.body;

  const { rows: mrows } = await pool.query('SELECT id FROM metrics WHERE id = $1', [id]);
  if (!mrows[0]) return res.status(404).json({ error: 'Metric not found' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hasFormula = !!(formula_expr && String(formula_expr).trim());
    // Only force "document required" when a formula is actually being set;
    // clearing a formula (making the metric manual) leaves the flag untouched.
    await client.query(
      `UPDATE metrics SET formula_expr = $1, formula_unit = $2, value_label = $3,
              requires_document = CASE WHEN $5 THEN true ELSE requires_document END
       WHERE id = $4`,
      [hasFormula ? formula_expr : null, hasFormula ? (formula_unit || null) : null,
       value_label || null, id, hasFormula]);

    await client.query('DELETE FROM metric_inputs WHERE metric_id = $1', [id]);
    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      if (!inp.var || !inp.label) continue;
      await client.query(
        'INSERT INTO metric_inputs (metric_id, var, code, label, sort_order) VALUES ($1,$2,$3,$4,$5)',
        [id, inp.var.trim(), inp.code || null, inp.label.trim(), i]);
    }

    await client.query('DELETE FROM metric_bands WHERE metric_id = $1', [id]);
    for (const b of bands) {
      if (b.band === undefined || b.band === null || b.band === '') continue;
      const min = b.min_value === '' || b.min_value === undefined ? null : Number(b.min_value);
      const max = b.max_value === '' || b.max_value === undefined ? null : Number(b.max_value);
      await client.query(
        'INSERT INTO metric_bands (metric_id, band, min_value, max_value) VALUES ($1,$2,$3,$4)',
        [id, Number(b.band), min, max]);
    }
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: 'Could not save formula: ' + e.message });
  } finally {
    client.release();
  }
});

// Download the prescribed data-entry template (XLSX) for a metric.
router.get('/metrics/:code/template', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT data_template_file FROM metrics WHERE code = $1', [req.params.code]);
  const file = rows[0] && rows[0].data_template_file;
  if (!file) return res.status(404).json({ error: 'No data template for this metric' });
  const full = path.join(TEMPLATE_DIR, path.basename(file)); // basename guards against traversal
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'Template file not found on server' });
  res.download(full, `AAA_DataTemplate_${req.params.code}.xlsx`);
});

// Create a new metric (master-data management — super_admin/iqac only)
router.post('/metrics', requireAuth, requireRole('super_admin', 'iqac'), async (req, res) => {
  const { key_indicator_id, code, title, metric_type, max_score, documents_required, requires_document, instructions, not_to_be_included, sort_order } = req.body;
  if (!key_indicator_id || !code || !title || !metric_type) {
    return res.status(400).json({ error: 'key_indicator_id, code, title, metric_type required' });
  }
  const { rows } = await pool.query(
    `INSERT INTO metrics (key_indicator_id, code, title, metric_type, max_score, documents_required, requires_document, instructions, not_to_be_included, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,false),$8,$9,COALESCE($10,0)) RETURNING *`,
    [key_indicator_id, code, title, metric_type, max_score || 0, documents_required, requires_document, instructions, not_to_be_included, sort_order]
  );
  res.status(201).json(rows[0]);
});

module.exports = router;
