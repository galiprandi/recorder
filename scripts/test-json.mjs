#!/usr/bin/env node
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { run } from 'node:test';

const testFiles = readdirSync('tests')
  .filter((name) => name.endsWith('.test.mjs'))
  .map((name) => join('tests', name));

const events = [];
let failed = false;
const stream = run({ files: testFiles });
for await (const event of stream) {
  if (event.type === 'test:pass' || event.type === 'test:fail') events.push(event);
  if (event.type === 'test:fail') failed = true;
}

const byFile = new Map();
const byId = new Map();
for (const event of events) byId.set(`${event.data.file}:${event.data.testId}`, event.data);

for (const event of events) {
  const data = event.data;
  if (!data.nesting) continue;
  const key = data.file || 'unknown';
  if (!byFile.has(key)) byFile.set(key, []);
  const parent = byId.get(`${data.file}:${data.parentId}`);
  byFile.get(key).push({
    ancestorTitles: parent ? [parent.name] : [],
    status: event.type === 'test:pass' ? 'passed' : 'failed',
    title: data.name,
  });
}

const output = {
  testResults: [...byFile.entries()].map(([name, assertionResults]) => ({
    name,
    assertionResults,
  })),
};

mkdirSync('.context', { recursive: true });
writeFileSync('.context/test-results.json', `${JSON.stringify(output, null, 2)}\n`);
if (failed) console.error('Tests failed. Run npm test for details.');
process.exitCode = failed ? 1 : 0;
