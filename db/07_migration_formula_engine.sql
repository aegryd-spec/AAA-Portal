-- =====================================================================
-- Migration 07: formula engine — structured data entry + auto calculation
-- + auto band/score for quantitative (QnM) metrics.
--
-- A QnM metric can declare named inputs (a, b, …), a formula over them
-- (e.g. 'a / b * 100'), and numeric band thresholds. The department enters
-- the raw sub-data points; the server computes the value from the formula
-- and maps it to a 0-4 band automatically (no manual scoring).
--
-- Idempotent. Fresh installs get this after 01-06.
-- =====================================================================

ALTER TABLE metrics ADD COLUMN IF NOT EXISTS formula_expr TEXT;          -- e.g. 'a / b * 100'; NULL = no auto-calc
ALTER TABLE metrics ADD COLUMN IF NOT EXISTS formula_unit VARCHAR(10);   -- '%' or 'count'
ALTER TABLE metrics ADD COLUMN IF NOT EXISTS value_label TEXT;           -- what the computed value represents

CREATE TABLE IF NOT EXISTS metric_inputs (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    metric_id  UUID NOT NULL REFERENCES metrics(id) ON DELETE CASCADE,
    var        VARCHAR(4) NOT NULL,       -- variable name used in the formula: a, b, c …
    code       VARCHAR(20),               -- the manual's sub-data-point code, e.g. '1.2.1.1'
    label      TEXT NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    UNIQUE(metric_id, var)
);
CREATE INDEX IF NOT EXISTS idx_metric_inputs_metric ON metric_inputs(metric_id);

CREATE TABLE IF NOT EXISTS metric_bands (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    metric_id  UUID NOT NULL REFERENCES metrics(id) ON DELETE CASCADE,
    band       SMALLINT NOT NULL CHECK (band BETWEEN 0 AND 4),
    min_value  NUMERIC,                   -- value >= min_value (NULL = open-ended low)
    max_value  NUMERIC,                   -- value <  max_value (NULL = open-ended high)
    UNIQUE(metric_id, band)
);

ALTER TABLE submissions ADD COLUMN IF NOT EXISTS data_values    JSONB;         -- {"a": 18, "b": 92}
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS computed_value  NUMERIC(14,2);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS computed_band   SMALLINT;

-- ---------------------------------------------------------------------
-- Seed a curated starter set of formula-enabled metrics.
-- ---------------------------------------------------------------------

-- 1.2.1  Percentage of new courses = new / total * 100  (bands from Benchmarks)
UPDATE metrics SET formula_expr='a / b * 100', formula_unit='%',
  value_label='Percentage of new courses introduced'
  WHERE code='1.2.1';
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'a','1.2.1.1','Number of new courses introduced during the last five years',0 FROM metrics WHERE code='1.2.1'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'b','1.2.1.2','Total number of courses offered across all programmes (last five years)',1 FROM metrics WHERE code='1.2.1'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_bands (metric_id, band, min_value, max_value)
SELECT m.id, v.band, v.lo, v.hi FROM metrics m JOIN (VALUES
  (4,20,NULL),(3,15,20),(2,10,15),(1,5,10),(0,NULL,5)
) AS v(band,lo,hi) ON m.code='1.2.1'
ON CONFLICT (metric_id, band) DO UPDATE SET min_value=EXCLUDED.min_value, max_value=EXCLUDED.max_value;

-- 5.2.1  Percentage of placement = placed / outgoing * 100
UPDATE metrics SET formula_expr='a / b * 100', formula_unit='%',
  value_label='Percentage of outgoing students placed'
  WHERE code='5.2.1';
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'a','5.2.1.1','Number of outgoing students placed (last five years)',0 FROM metrics WHERE code='5.2.1'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'b','5.2.1.2','Total number of outgoing students (last five years)',1 FROM metrics WHERE code='5.2.1'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_bands (metric_id, band, min_value, max_value)
SELECT m.id, v.band, v.lo, v.hi FROM metrics m JOIN (VALUES
  (4,80,NULL),(3,60,80),(2,40,60),(1,20,40),(0,NULL,20)
) AS v(band,lo,hi) ON m.code='5.2.1'
ON CONFLICT (metric_id, band) DO UPDATE SET min_value=EXCLUDED.min_value, max_value=EXCLUDED.max_value;

-- 2.4.1  Percentage of full-time teachers against sanctioned posts = teachers / sanctioned * 100
UPDATE metrics SET formula_expr='a / b * 100', formula_unit='%',
  value_label='Percentage of full-time teachers against sanctioned posts'
  WHERE code='2.4.1';
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'a','2.4.1.2','Number of full-time teachers (year-wise total, last five years)',0 FROM metrics WHERE code='2.4.1'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'b','2.4.1.1','Total number of sanctioned posts (year-wise total, last five years)',1 FROM metrics WHERE code='2.4.1'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_bands (metric_id, band, min_value, max_value)
SELECT m.id, v.band, v.lo, v.hi FROM metrics m JOIN (VALUES
  (4,90,NULL),(3,80,90),(2,70,80),(1,60,70),(0,NULL,60)
) AS v(band,lo,hi) ON m.code='2.4.1'
ON CONFLICT (metric_id, band) DO UPDATE SET min_value=EXCLUDED.min_value, max_value=EXCLUDED.max_value;

-- 3.4.2  Number of patents awarded (count-based) — value = a, banded by count.
UPDATE metrics SET formula_expr='a', formula_unit='count',
  value_label='Number of patents awarded (last five years)'
  WHERE code='3.4.2';
INSERT INTO metric_inputs (metric_id, var, code, label, sort_order)
SELECT id,'a','3.4.2.1','Total number of patents awarded during the last five years',0 FROM metrics WHERE code='3.4.2'
ON CONFLICT (metric_id, var) DO UPDATE SET code=EXCLUDED.code, label=EXCLUDED.label;
INSERT INTO metric_bands (metric_id, band, min_value, max_value)
SELECT m.id, v.band, v.lo, v.hi FROM metrics m JOIN (VALUES
  (4,10,NULL),(3,6,10),(2,3,6),(1,1,3),(0,NULL,1)
) AS v(band,lo,hi) ON m.code='3.4.2'
ON CONFLICT (metric_id, band) DO UPDATE SET min_value=EXCLUDED.min_value, max_value=EXCLUDED.max_value;
