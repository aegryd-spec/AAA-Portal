import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../AuthContext';
import StatusStamp from '../components/StatusStamp';

const UNIVERSITY = ['super_admin', 'iqac', 'peer_team', 'viewer'];

function Bar({ value, max, good }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div className={`bar${good ? ' good' : ''}`}><span style={{ width: `${pct}%` }} /></div>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const [cycles, setCycles] = useState([]);
  const [cycleId, setCycleId] = useState('');
  const [departments, setDepartments] = useState([]);
  const [tree, setTree] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [criterionId, setCriterionId] = useState('');
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  const isUniversity = UNIVERSITY.includes(user.role);
  const canFilter = isUniversity || user.role === 'campus_director';

  useEffect(() => {
    api.auditCycles().then((rows) => { setCycles(rows); if (rows[0]) setCycleId(rows[0].id); });
    api.departments().then(setDepartments).catch(() => {});
    api.criteriaTree().then(setTree).catch(() => {});
  }, []);

  useEffect(() => {
    if (!cycleId) return;
    setLoading(true);
    const params = { audit_cycle_id: cycleId };
    if (schoolId) params.school_id = schoolId;
    if (criterionId) params.criterion_id = criterionId;
    api.dashboardSummary(params).then(setSummary).finally(() => setLoading(false));
  }, [cycleId, schoolId, criterionId]);

  const kpis = useMemo(() => {
    if (!summary) return null;
    const total = summary.byStatus.reduce((a, s) => a + s.count, 0);
    const by = Object.fromEntries(summary.byStatus.map((s) => [s.status, s.count]));
    const finalized = by.finalized || 0;
    const inReview = (by.submitted || 0) + (by.dvv_review || 0) + (by.dvv_verified || 0) + (by.peer_review || 0);
    return { total, finalized, inReview, pct: total ? Math.round((finalized / total) * 100) : 0 };
  }, [summary]);

  const scopeLine = isUniversity
    ? 'University-wide view across all campuses and departments.'
    : user.role === 'campus_director' ? `Campus view — ${user.campus_name || 'your campus'}.`
    : 'Your department.';

  return (
    <div>
      <div className="page-kicker">Overview</div>
      <h1 className="page-title">Audit Dashboard</h1>
      <p className="muted" style={{ marginBottom: 18 }}>{scopeLine}</p>

      <div className="filterbar">
        <div className="fld">
          <label>Audit cycle</label>
          <select value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
            {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {canFilter && (
          <div className="fld">
            <label>School / Department</label>
            <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}{d.campus_name ? ` · ${d.campus_name}` : ''}</option>)}
            </select>
          </div>
        )}
        <div className="fld">
          <label>Criterion</label>
          <select value={criterionId} onChange={(e) => setCriterionId(e.target.value)}>
            <option value="">All criteria</option>
            {tree.map((c) => <option key={c.id} value={c.id}>{c.code}. {c.title}</option>)}
          </select>
        </div>
        {(schoolId || criterionId) && (
          <button className="btn secondary" onClick={() => { setSchoolId(''); setCriterionId(''); }}>Clear filters</button>
        )}
      </div>

      {loading && <p className="muted">Loading…</p>}

      {!loading && summary && kpis && (
        <>
          <div className="kpi-row">
            <div className="kpi info"><div className="kpi-value">{kpis.total}</div><div className="kpi-label">Submissions</div></div>
            <div className="kpi wait"><div className="kpi-value">{kpis.inReview}</div><div className="kpi-label">In review</div></div>
            <div className="kpi good"><div className="kpi-value">{kpis.finalized}</div><div className="kpi-label">Finalized</div></div>
            <div className="kpi"><div className="kpi-value">{kpis.pct}%</div><div className="kpi-label">Complete</div></div>
          </div>

          <div className="card">
            <div className="card-title">Status breakdown</div>
            <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {summary.byStatus.length === 0 && <span className="muted">No submissions for this selection.</span>}
              {summary.byStatus.map((s) => (
                <span key={s.status} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <StatusStamp status={s.status} /> <span className="muted">{s.count}</span>
                </span>
              ))}
            </div>
          </div>

          {isUniversity && summary.byCampus && summary.byCampus.length > 0 && !schoolId && (
            <div className="card">
              <div className="card-title">By Campus</div>
              <div style={{ marginTop: 6 }}>
                {summary.byCampus.map((c) => (
                  <div className="ledger-row" key={c.campus_name}>
                    <span className="ledger-code">⌂</span>
                    <span style={{ flex: 1 }}>{c.campus_name} <span className="muted">· {c.departments} dept(s)</span></span>
                    <Bar value={c.finalized} max={c.total} good />
                    <span className="muted" style={{ minWidth: 92, textAlign: 'right' }}>{c.finalized}/{c.total} done</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {summary.byCriterion && summary.byCriterion.length > 0 && (
            <div className="card">
              <div className="card-title">By Criterion</div>
              <div style={{ marginTop: 6 }}>
                {summary.byCriterion.map((c) => (
                  <div className="ledger-row" key={c.criterion_code}>
                    <span className="ledger-code">{c.criterion_code}</span>
                    <span style={{ flex: 1 }}>{c.criterion_title}</span>
                    <Bar value={c.finalized} max={c.total} good />
                    <span className="muted" style={{ minWidth: 92, textAlign: 'right' }}>{c.finalized}/{c.total} done</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-title">By Department</div>
            <div style={{ marginTop: 6 }}>
              {summary.byDepartment.length === 0 && <span className="muted">No department activity yet.</span>}
              {summary.byDepartment.map((d) => (
                <div className="ledger-row" key={(d.campus_name || '') + d.department_name}>
                  <span style={{ flex: 1 }}>{d.department_name}{isUniversity && d.campus_name ? <span className="muted"> · {d.campus_name}</span> : ''}</span>
                  <Bar value={d.finalized} max={d.total} good />
                  <span className="muted" style={{ minWidth: 92, textAlign: 'right' }}>{d.finalized}/{d.total} done</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
