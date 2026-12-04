import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '.tmp', 'test-dist');
const TSC_BIN = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

function collectTestFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

try {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  execFileSync(process.execPath, [TSC_BIN, '-p', 'tsconfig.test.json'], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  const testFiles = collectTestFiles(OUT_DIR);
  if (testFiles.length === 0) {
    throw new Error('No compiled *.test.js files found under .tmp/test-dist');
  }

  execFileSync(process.execPath, ['--test', ...testFiles], {
    cwd: ROOT,
    stdio: 'inherit',
  });
} finally {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
}
