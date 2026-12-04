import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');

async function main() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, 'schemas'), { recursive: true });

  const commonOptions = {
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    mainFields: ['module', 'main'],
    external: ['gi://*', 'resource://*'],
    sourcemap: false,
    logLevel: 'info',
  };

  await build({
    ...commonOptions,
    entryPoints: [path.join(ROOT, 'extension', 'src', 'extension.ts')],
    outfile: path.join(DIST_DIR, 'extension.js'),
  });

  await build({
    ...commonOptions,
    entryPoints: [path.join(ROOT, 'prefs', 'src', 'prefs.ts')],
    outfile: path.join(DIST_DIR, 'prefs.js'),
  });

  fs.copyFileSync(
    path.join(ROOT, 'extension', 'metadata.json'),
    path.join(DIST_DIR, 'metadata.json'),
  );
  fs.copyFileSync(
    path.join(ROOT, 'extension', 'styles', 'stylesheet.css'),
    path.join(DIST_DIR, 'stylesheet.css'),
  );
  fs.copyFileSync(
    path.join(ROOT, 'schemas', 'org.gnome.shell.extensions.nasu-island.gschema.xml'),
    path.join(DIST_DIR, 'schemas', 'org.gnome.shell.extensions.nasu-island.gschema.xml'),
  );

  for (const bundleName of ['extension.js', 'prefs.js']) {
    const bundlePath = path.join(DIST_DIR, bundleName);
    if (!fs.existsSync(bundlePath)) {
      throw new Error(`Missing built artifact: ${bundlePath}`);
    }
    execFileSync(process.execPath, ['--check', bundlePath], { stdio: 'inherit' });
  }

  const extensionCode = fs.readFileSync(path.join(DIST_DIR, 'extension.js'), 'utf8');
  if (/from\s+["']gi:\/\/(Gtk|Adw|Gdk|Gsk)/.test(extensionCode)) {
    throw new Error('Built dist/extension.js violates Shell/GTK import boundary');
  }
  if (!/export\s*\{[^}]*as\s+default\b|export\s+default\b/.test(extensionCode)) {
    throw new Error('Built dist/extension.js is missing an ESM default export');
  }

  const prefsCode = fs.readFileSync(path.join(DIST_DIR, 'prefs.js'), 'utf8');
  if (/from\s+["'](gi:\/\/(St|Clutter|Meta|Shell|Mtk)|resource:\/\/\/org\/gnome\/shell\/)/.test(prefsCode)) {
    throw new Error('Built dist/prefs.js violates GTK/Shell import boundary');
  }
  if (!/export\s*\{[^}]*as\s+default\b|export\s+default\b/.test(prefsCode)) {
    throw new Error('Built dist/prefs.js is missing an ESM default export');
  }

  const metadata = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'metadata.json'), 'utf8'));
  if (
    metadata.uuid !== 'nasu-island@nhatnam201104.github.io' ||
    !Array.isArray(metadata['shell-version']) ||
    !metadata['shell-version'].includes('50')
  ) {
    throw new Error('Built dist/metadata.json failed manifest verification');
  }

  console.log('[build] Verified dist/extension.js, dist/prefs.js, and dist/metadata.json');
}

main().catch((err) => {
  console.error('[build] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
