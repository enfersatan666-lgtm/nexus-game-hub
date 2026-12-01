#!/usr/bin/env node
// Static checks on supabase/migrations (no DB access). Exit 1 on errors; warnings never fail.
// Usage: node scripts/check-migrations.mjs [dir]
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'supabase/migrations';
const errors = [];
const warnings = [];
const files = fs.readdirSync(dir).filter((f) => !f.startsWith('.')).sort();

const seen = new Map();
const nums = [];
for (const f of files) {
  if (!f.endsWith('.sql')) { errors.push(`${f}: only .sql files are allowed in ${dir}`); continue; }
  const m = /^(\d{4})_([A-Za-z0-9_-]+)\.sql$/.exec(f);
  if (!m) { errors.push(`${f}: name must be NNNN_name.sql (4 digits, then letters/digits/_/-)`); continue; }
  const n = Number(m[1]);
  if (seen.has(n)) errors.push(`${f}: duplicate prefix ${m[1]} (also ${seen.get(n)})`);
  seen.set(n, f);
  nums.push(n);
}
nums.sort((a, b) => a - b);
if (nums.length) {
  if (nums[0] !== 1) errors.push(`numbering must start at 0001 (found ${String(nums[0]).padStart(4, '0')})`);
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] !== nums[i - 1] && nums[i] !== nums[i - 1] + 1) {
      errors.push(`gap in numbering between ${String(nums[i - 1]).padStart(4, '0')} and ${String(nums[i]).padStart(4, '0')}`);
    }
  }
}

const strip = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
for (const f of files) {
  if (!/^\d{4}_.*\.sql$/.test(f)) continue;
  const sql = strip(fs.readFileSync(path.join(dir, f), 'utf8'));
  const lower = sql.toLowerCase();
  for (const m of lower.matchAll(/create\s+table\s+(?!if\s+not\s+exists)([\w."]+)/g)) {
    warnings.push(`${f}: "create table ${m[1]}" without "if not exists" (not re-runnable)`);
  }
  for (const m of lower.matchAll(/create\s+policy\s+("[^"]+"|[\w]+)\s+on\s+([\w."]+)/g)) {
    const [, name, table] = m;
    const before = lower.slice(0, m.index);
    const re = new RegExp(`drop\\s+policy\\s+if\\s+exists\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+on\\s+${table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    if (!re.test(before)) warnings.push(`${f}: "create policy ${name}" without a preceding "drop policy if exists ${name} on ${table}"`);
  }
}

for (const w of warnings) console.log(`::warning::${w}`);
for (const e of errors) console.log(`::error::${e}`);
console.log(`${files.length} file(s) checked: ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
