// Run: node --test scripts/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapMigrations, toTimestamp, prepare } from './prepare-migrations.mjs';

test('timestamp mapping', () => {
  assert.equal(toTimestamp('0001'), '20260101000001');
  assert.equal(toTimestamp('0012'), '20260101000012');
});

test('mapping keeps order and names', () => {
  const r = mapMigrations(['0002_b.sql', '0001_a.sql']);
  assert.deepEqual(r.map((x) => x.to), ['20260101000001_a.sql', '20260101000002_b.sql']);
});

test('rejects bad names and duplicates', () => {
  assert.throws(() => mapMigrations(['init.sql']));
  assert.throws(() => mapMigrations(['0001_a.sql', '0001_b.sql']));
});

test('prepare writes copies, config and functions', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
  const src = path.join(d, 'src'); const fn = path.join(d, 'fn', 'hook');
  fs.mkdirSync(src); fs.mkdirSync(fn, { recursive: true });
  fs.writeFileSync(path.join(src, '0001_a.sql'), 'select 1;');
  fs.writeFileSync(path.join(fn, 'index.ts'), '//');
  const out = path.join(d, 'out');
  prepare({ src, out, functions: path.join(d, 'fn') });
  assert.equal(fs.readFileSync(path.join(out, 'supabase/migrations/20260101000001_a.sql'), 'utf8'), 'select 1;');
  assert.ok(fs.existsSync(path.join(out, 'supabase/config.toml')));
  assert.ok(fs.existsSync(path.join(out, 'supabase/functions/hook/index.ts')));
});
