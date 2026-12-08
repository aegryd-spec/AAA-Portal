const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { visibleDepartmentIds } = require('../middleware/scope');

const router = express.Router();

// NAAC-style grade from a 0-4 CGPA.
function grade(cgpa) {
  if (cgpa >= 3.51) return 'A++';
  if (cgpa >= 3.26) return 'A+';
  if (cgpa >= 3.01) return 'A';
  if (cgpa >= 2.76) return 'B++';
  if (cgpa >= 2.51) return 'B+';
  if (cgpa >= 2.01) return 'B';
  if (cgpa >= 1.51) return 'C';
  return 'D';
}

// Mock accreditation for a department: projected marks per criterion from the
// best score available (verified first, else self-assessed), scaled by weightage.
// Lets a school/department director see where the school stands before the real audit.
router.get('/', requireAuth, async (req, res) => {
  const { audit_cycle_id } = req.query;
  let school_id = req.query.school_id;

  const scope = await visibleDepartmentIds(req.user);
  if (!scope.all) {
    if (scope.ids.length === 0) return res.status(403).json({ error: 'No department in your scope' });
    if (!school_id || !scope.ids.includes(school_id)) school_id = scope.ids[0];
  }
  if (!school_id) return res.status(400).json({ error: 'school_id required' });

  const params = [school_id];
  let cycleClause = '';
  if (audit_cycle_id) { params.push(audit_cycle_id); cycleClause = `AND s.audit_cycle_id = $${params.length}`; }

  // Per criterion: max possible (sum of metric max_score) and projected
  // (sum of best_score/4 * max_score over answered metrics).
  const { rows } = await pool.query(
    `SELECT cr.code AS criterion_code, cr.title AS criterion_title,
            cr.max_score AS criterion_max,
            COUNT(m.id)::int AS total_metrics,
            COUNT(s.id)::int AS answered,
            COALESCE(SUM( COALESCE(s.verified_score, s.self_score, 0) / 4.0 * m.max_score ), 0)::numeric(10,2) AS projected
     FROM criteria cr
     JOIN key_indicators ki ON ki.criterion_id = cr.id
     JOIN metrics m ON m.key_indicator_id = ki.id
     LEFT JOIN submissions s ON s.metric_id = m.id AND s.school_id = $1 ${cycleClause}
     GROUP BY cr.code, cr.title, cr.max_score
     ORDER BY cr.code`, params);

  const totalMax = rows.reduce((a, r) => a + Number(r.criterion_max), 0) || 1000;
  const totalProjected = rows.reduce((a, r) => a + Number(r.projected), 0);
  const cgpa = (totalProjected / totalMax) * 4;

  const { rows: sch } = await pool.query(
    `SELECT sc.name AS school_name, c.name AS campus_name
     FROM schools sc LEFT JOIN campuses c ON c.id = sc.campus_id WHERE sc.id = $1`, [school_id]);

  res.json({
    school: sch[0] || null,
    criteria: rows.map((r) => ({
      ...r,
      projected: Number(r.projected),
      criterion_max: Number(r.criterion_max),
      pct: Number(r.criterion_max) ? Math.round((Number(r.projected) / Number(r.criterion_max)) * 100) : 0,
    })),
    total_projected: Number(totalProjected.toFixed(2)),
    total_max: totalMax,
    cgpa: Number(cgpa.toFixed(2)),
    grade: grade(cgpa),
  });
});

module.exports = router;
