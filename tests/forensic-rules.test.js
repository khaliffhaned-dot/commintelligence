import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('IMAGE_CHECK flag is enabled in wrangler config', () => {
  const raw = fs.readFileSync(path.resolve('wrangler.jsonc'), 'utf8');
  assert.match(raw, /"IMAGE_CHECK":\s*"on"/);
});
