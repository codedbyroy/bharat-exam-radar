import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('applies the exam groups migration twice and supports canonical exam key lookups', () => {
  const initial = readFileSync(new URL('../../migrations/0001_init.sql', import.meta.url), 'utf8');
  const examGroups = readFileSync(new URL('../../migrations/0002_exam_groups_and_indexes.sql', import.meta.url), 'utf8');

  const output = execFileSync('sqlite3', [':memory:'], {
    encoding: 'utf8',
    input: [
      '.bail on',
      '.mode list',
      initial,
      examGroups,
      examGroups,
      `SELECT type || ':' || name FROM sqlite_master
       WHERE (type = 'index' AND tbl_name = 'jobs')
          OR (type = 'table' AND name = 'exam_groups')
       ORDER BY name;`,
      `INSERT INTO jobs (id, status, state, category, last_date, data)
       VALUES ('sample-job', 'open', 'Delhi', 'SSC', '2026-12-31',
               '{"canonicalExamKey":"ssc-cgl","examPhase":"tier-1"}');
       SELECT id, json_extract(data, '$.examPhase')
       FROM jobs
       WHERE json_extract(data, '$.canonicalExamKey') = 'ssc-cgl';`,
    ].join('\n'),
  }).trim().split('\n');

  expect(output.slice(0, -1)).toEqual(expect.arrayContaining([
    'index:jobs_level_idx',
    'index:jobs_organization_idx',
    'index:jobs_posted_at_idx',
    'index:jobs_vacancies_idx',
    'index:jobs_canonical_exam_key_idx',
    'index:jobs_exam_phase_idx',
    'table:exam_groups',
  ]));
  expect(output.at(-1)).toBe('sample-job|tier-1');
});
