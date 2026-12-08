import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../AuthContext';

const UNIVERSITY = ['super_admin', 'iqac'];

export default function MockAccreditation() {
  const { user } = useAuth();
  const [departments, setDepartments] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [cycles, setCycles] = useState([]);
  const [cycleId, setCycleId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const canPickSchool = UNIVERSITY.includes(user.role) || user.role === 'campus_director';

  useEffect(() => {
    api.auditCycles().then((rows) => { setCycles(rows); if (rows[0]) setCycleId(rows[0].id); });
    if (canPickSchool) api.departments().then((rows) => { setDepartments(rows); if (rows[0]) setSchoolId(rows[0].id); });
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!cycleId) return;
    setLoading(true); setError('');
    const params = { audit_cycle_id: cycleId };
    if (schoolId) params.school_id = schoolId;
    api.mockAccreditation(params).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [cycleId, schoolId]);

  return (
    <div>
      <div className="page-kicker">Projection</div>
      <h1 className="page-title">Mock Accreditation</h1>
      <p className="muted" style={{ marginBottom: 18 }}>
        A projected score for the school before the real audit — based on the best score available for each
        metric (verified, else self-assessed). Use it to see where the school stands and where to focus.
      </p>

      <div className="filterbar">
        <div className="fld">
          <label>Audit cycle</label>
          <select value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
            {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {canPickSchool && (
          <div className="fld">
            <label>School / Department</label>
            <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}{d.campus_name ? ` · ${d.campus_name}` : ''}</option>)}
            </select>
          </div>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}
      {loading && <p className="muted">Calculating…</p>}

      {!loading && data && (
        <>
          <div className="card" style={{ display: 'flex', gap: 28, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="grade-badge">
              <span className="g">{data.grade}</span>
              <span className="c">CGPA {data.cgpa.toFixed(2)}</span>
            </div>
            <div style={{ flex: 1, minWidth: 240 }}>
              <div className="card-title" style={{ marginBottom: 2 }}>{data.school ? data.school.school_name : 'School'}</div>
              <div className="muted" style={{ marginBottom: 12 }}>{data.school && data.school.campus_name}</div>
              <div style={{ fontSize: 14 }}>
                Projected marks: <strong>{data.total_projected}</strong> <span className="muted">/ {data.total_max}</span>
              </div>
              <div className="bar good" style={{ marginTop: 8, maxWidth: 420 }}>
                <span style={{ width: `${Math.round((data.total_projected / data.total_max) * 100)}%` }} />
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                Projection on a 0–4 scale. Grades: A++ (≥3.51) · A+ · A · B++ · B+ · B · C · D. A mock figure only — not the official NAAC score.
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">Projected marks by criterion</div>
            <div style={{ marginTop: 10 }}>
              {data.criteria.map((c) => (
                <div className="crit-row" key={c.criterion_code}>
                  <span className="cc">{c.criterion_code}</span>
                  <span>{c.criterion_title}
                    <div className="muted" style={{ fontSize: 11.5 }}>{c.answered}/{c.total_metrics} metrics answered</div>
                  </span>
                  <div className={`bar${c.pct >= 60 ? ' good' : ''}`}><span style={{ width: `${c.pct}%` }} /></div>
                  <span className="cp">{c.projected} / {c.criterion_max}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
