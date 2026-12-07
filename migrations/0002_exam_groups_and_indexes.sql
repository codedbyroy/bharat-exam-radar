CREATE INDEX IF NOT EXISTS jobs_level_idx ON jobs(json_extract(data, '$.level'));
CREATE INDEX IF NOT EXISTS jobs_organization_idx ON jobs(json_extract(data, '$.organization'));
CREATE INDEX IF NOT EXISTS jobs_posted_at_idx ON jobs(json_extract(data, '$.postedAt'));
CREATE INDEX IF NOT EXISTS jobs_vacancies_idx ON jobs(json_extract(data, '$.vacancies'));
CREATE INDEX IF NOT EXISTS jobs_canonical_exam_key_idx ON jobs(json_extract(data, '$.canonicalExamKey'));
CREATE INDEX IF NOT EXISTS jobs_exam_phase_idx ON jobs(json_extract(data, '$.examPhase'));

CREATE TABLE IF NOT EXISTS exam_groups (
  canonical_exam_key TEXT PRIMARY KEY,
  phase_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ''
);
