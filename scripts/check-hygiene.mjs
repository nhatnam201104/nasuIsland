import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const failures = [];

function fail(message) {
  failures.push(message);
  console.error(`[hygiene] FAIL: ${message}`);
}

function pass(message) {
  console.log(`[hygiene] PASS: ${message}`);
}

function checkMetadata() {
  const metadataPath = path.join(ROOT, 'extension', 'metadata.json');
  if (!fs.existsSync(metadataPath)) {
    fail('Missing extension/metadata.json');
    return;
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch (err) {
    fail(`Invalid JSON in extension/metadata.json: ${err instanceof Error ? err.message : err}`);
    return;
  }

  if (meta.uuid !== 'nasu-island@nhatnam201104.github.io') {
    fail(`extension/metadata.json uuid must be "nasu-island@nhatnam201104.github.io", got "${meta.uuid}"`);
  }
  if (meta.name !== 'nasuIsland') {
    fail(`extension/metadata.json name must be "nasuIsland", got "${meta.name}"`);
  }
  if (typeof meta.description !== 'string' || meta.description.trim().length === 0) {
    fail('extension/metadata.json description must be a non-empty string');
  }
  if (meta['settings-schema'] !== 'org.gnome.shell.extensions.nasu-island') {
    fail(`extension/metadata.json settings-schema must be "org.gnome.shell.extensions.nasu-island"`);
  }
  if (!Array.isArray(meta['shell-version']) || !meta['shell-version'].includes('50')) {
    fail('extension/metadata.json shell-version must include "50"');
  }
  if (failures.length === 0) {
    pass('extension/metadata.json matches GNOME Shell 50 requirements');
  }
}

function checkGSettingsSchema() {
  const schemaDir = path.join(ROOT, 'schemas');
  const schemaFile = path.join(schemaDir, 'org.gnome.shell.extensions.nasu-island.gschema.xml');
  if (!fs.existsSync(schemaFile)) {
    fail('Missing schemas/org.gnome.shell.extensions.nasu-island.gschema.xml');
    return;
  }
  const compiledInTree = path.join(schemaDir, 'gschemas.compiled');
  if (fs.existsSync(compiledInTree)) {
    fail('schemas/gschemas.compiled must not exist in repository tree');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nasu-schema-'));
  try {
    const res = spawnSync('glib-compile-schemas', ['--strict', `--targetdir=${tmpDir}`, schemaDir], {
      encoding: 'utf8',
    });
    if (res.error) {
      fail(`glib-compile-schemas failed to execute: ${res.error.message}`);
      return;
    }
    if (res.status !== 0) {
      fail(`glib-compile-schemas --strict failed: ${(res.stderr || res.stdout || '').trim()}`);
      return;
    }
    pass('GSettings schema compiles cleanly with glib-compile-schemas --strict');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function checkTrackedSecretsAndJunk() {
  const trackedRaw = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  const trackedFiles = trackedRaw.split('\0').filter(Boolean);

  const forbiddenPathPatterns = [
    /(^|\/)\.env(\..+)?$/,
    /\.pem$/i,
    /\.key$/i,
    /(^|\/)id_rsa(\.pub)?$/,
    /(^|\/)node_modules\//,
    /(^|\/)target\//,
    /(^|\/)dist\//,
    /(^|\/)\.DS_Store$/,
    /(^|\/)Thumbs\.db$/i,
    /^schemas\/gschemas\.compiled$/,
  ];

  const secretPatterns = [
    new RegExp(['gh', 'p_[A-Za-z0-9]{20,}'].join('')),
    new RegExp(['gh', 'o_[A-Za-z0-9]{20,}'].join('')),
    new RegExp(['github_', 'pat_[A-Za-z0-9_]{20,}'].join('')),
    new RegExp(['AK', 'IA[0-9A-Z]{16}'].join('')),
    new RegExp(['-----BEGIN (?:RSA |EC |OPENSSH )?', 'PRIVATE KEY-----'].join('')),
  ];

  let foundBad = false;
  for (const relPath of trackedFiles) {
    if (relPath !== '.env.example' && !relPath.endsWith('/.env.example')) {
      for (const pattern of forbiddenPathPatterns) {
        if (pattern.test(relPath)) {
          fail(`Forbidden tracked file path: ${relPath}`);
          foundBad = true;
        }
      }
    }

    const fullPath = path.join(ROOT, relPath);
    if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      continue;
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    for (const secretRe of secretPatterns) {
      if (secretRe.test(content)) {
        fail(`Potential hardcoded secret matched in tracked file: ${relPath}`);
        foundBad = true;
      }
    }
  }

  if (!foundBad) {
    pass(`Tracked files (${trackedFiles.length}) clean of secrets and forbidden artifacts`);
  }
}

function checkAgentsAndCiParity() {
  const agentsPath = path.join(ROOT, 'AGENTS.md');
  const ciWorkflowPath = path.join(ROOT, '.github', 'workflows', 'ci.yml');
  const localScriptPath = path.join(ROOT, 'scripts', 'ci-local.sh');

  for (const [label, filePath] of [
    ['AGENTS.md', agentsPath],
    ['.github/workflows/ci.yml', ciWorkflowPath],
    ['scripts/ci-local.sh', localScriptPath],
  ]) {
    if (!fs.existsSync(filePath)) {
      fail(`Missing required CI governance file: ${label}`);
      return;
    }
  }

  const agentsText = fs.readFileSync(agentsPath, 'utf8');
  const ciText = fs.readFileSync(ciWorkflowPath, 'utf8');
  const localText = fs.readFileSync(localScriptPath, 'utf8');

  const requiredCommandsInAgents = [
    './scripts/ci-local.sh',
    './scripts/ci-local.sh --hygiene-only',
    './scripts/ci-local.sh --extension-only',
    './scripts/ci-local.sh --daemon-only',
    'pnpm typecheck',
    'pnpm lint',
    'pnpm build',
    'pnpm test',
    'cargo fmt --all -- --check',
    'cargo clippy --workspace --all-targets -- -D warnings',
    'cargo test --workspace --locked',
  ];

  for (const cmd of requiredCommandsInAgents) {
    if (!agentsText.includes(cmd)) {
      fail(`AGENTS.md is missing canonical gate command: ${cmd}`);
    }
  }

  const requiredCiCalls = [
    './scripts/ci-local.sh --hygiene-only',
    './scripts/ci-local.sh --extension-only',
    './scripts/ci-local.sh --daemon-only',
  ];
  for (const call of requiredCiCalls) {
    if (!ciText.includes(call)) {
      fail(`.github/workflows/ci.yml must invoke "${call}" for CI/local parity`);
    }
  }

  if (!localText.includes('--hygiene-only') || !localText.includes('--extension-only') || !localText.includes('--daemon-only')) {
    fail('scripts/ci-local.sh must implement --hygiene-only, --extension-only, and --daemon-only');
  }

  if (!/^permissions:\s*\n\s+contents:\s*read\b/m.test(ciText)) {
    fail('.github/workflows/ci.yml must declare top-level permissions: contents: read');
  }
  if (!/^ {2}ci-gate:/m.test(ciText)) {
    fail('.github/workflows/ci.yml must define aggregator job ci-gate');
  }

  const usesMatches = [...ciText.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)];
  if (usesMatches.length === 0) {
    fail('.github/workflows/ci.yml has no GitHub Actions uses: steps');
  }
  for (const match of usesMatches) {
    const actionRef = match[1];
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*@[0-9a-f]{40}$/.test(actionRef)) {
      fail(`.github/workflows/ci.yml action is not pinned to a 40-char commit SHA: ${actionRef}`);
    }
  }

  pass('AGENTS.md, scripts/ci-local.sh, and .github/workflows/ci.yml gate commands & SHA pins match');
}

function checkProtocolSchemaAndFixtures() {
  const schemaPath = path.join(ROOT, 'protocol', 'ipc-v1.schema.json');
  const fixturesDir = path.join(ROOT, 'protocol', 'fixtures');
  if (!fs.existsSync(schemaPath)) {
    fail('Missing protocol/ipc-v1.schema.json');
    return;
  }
  let schema;
  try {
    schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  } catch (err) {
    fail(`Invalid JSON in protocol/ipc-v1.schema.json: ${err instanceof Error ? err.message : err}`);
    return;
  }

  const defs = schema.$defs;
  if (!defs || typeof defs !== 'object') {
    fail('protocol/ipc-v1.schema.json must define $defs');
    return;
  }

  const methods = new Set(defs.MethodName?.enum ?? []);
  const events = new Set(defs.EventName?.enum ?? []);
  const channels = new Set(defs.StreamChannel?.enum ?? []);
  const errorCodes = new Set(defs.ErrorCode?.enum ?? []);

  if (methods.size < 18 || events.size < 7 || channels.size !== 7 || errorCodes.size === 0) {
    fail('protocol/ipc-v1.schema.json $defs enums are incomplete');
    return;
  }

  const fixtureFiles = fs
    .readdirSync(fixturesDir)
    .filter((name) => name.endsWith('.json'))
    .sort();
  if (fixtureFiles.length === 0) {
    fail('No fixture files found under protocol/fixtures/');
    return;
  }

  const seenMethods = new Set();
  const seenEvents = new Set();
  let messageCount = 0;

  for (const file of fixtureFiles) {
    let entries;
    try {
      entries = JSON.parse(fs.readFileSync(path.join(fixturesDir, file), 'utf8'));
    } catch (err) {
      fail(`Malformed JSON in protocol/fixtures/${file}: ${err instanceof Error ? err.message : err}`);
      continue;
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      fail(`protocol/fixtures/${file} must be a non-empty JSON array`);
      continue;
    }

    for (let idx = 0; idx < entries.length; idx += 1) {
      const msg = entries[idx];
      const loc = `protocol/fixtures/${file}[${idx}]`;
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        fail(`${loc}: message must be an object`);
        continue;
      }
      if (msg.protocolVersion !== '1.0') {
        fail(`${loc}: protocolVersion must be "1.0"`);
      }
      if (msg.kind === 'request') {
        if (typeof msg.id !== 'string' || msg.id.length === 0) {
          fail(`${loc}: request.id must be a non-empty string`);
        }
        if (!methods.has(msg.method)) {
          fail(`${loc}: request.method "${msg.method}" is not in schema MethodName enum`);
        } else {
          seenMethods.add(msg.method);
        }
        if (!msg.params || typeof msg.params !== 'object' || Array.isArray(msg.params)) {
          fail(`${loc}: request.params must be an object`);
        }
        if ((msg.method === 'stream.subscribe' || msg.method === 'stream.unsubscribe') && !channels.has(msg.params.channel)) {
          fail(`${loc}: stream channel "${msg.params.channel}" is not in StreamChannel enum`);
        }
        if (msg.method === 'audio.setStreamVolume') {
          if (typeof msg.params.volume !== 'number' || msg.params.volume < 0 || msg.params.volume > 2) {
            fail(`${loc}: audio.setStreamVolume.volume out of [0.0, 2.0]`);
          }
        }
      } else if (msg.kind === 'response') {
        if (typeof msg.id !== 'string' || msg.id.length === 0) {
          fail(`${loc}: response.id must be a non-empty string`);
        }
        if (msg.ok === true) {
          if (!msg.result || typeof msg.result !== 'object' || Array.isArray(msg.result)) {
            fail(`${loc}: success response requires object result`);
          }
        } else if (msg.ok === false) {
          if (!msg.error || !errorCodes.has(msg.error.code) || typeof msg.error.message !== 'string') {
            fail(`${loc}: error response requires valid {code, message}`);
          }
        } else {
          fail(`${loc}: response.ok must be boolean`);
        }
      } else if (msg.kind === 'event') {
        if (!events.has(msg.event)) {
          fail(`${loc}: event "${msg.event}" is not in schema EventName enum`);
        } else {
          seenEvents.add(msg.event);
        }
        if (!msg.payload || typeof msg.payload !== 'object' || Array.isArray(msg.payload)) {
          fail(`${loc}: event.payload must be an object`);
        }
        if (msg.event === 'fft.frame') {
          const bands = msg.payload?.bands;
          if (!Array.isArray(bands) || bands.length !== 16 || bands.some((b) => typeof b !== 'number' || b < 0 || b > 1)) {
            fail(`${loc}: fft.frame.bands must have 16 numbers in [0.0, 1.0]`);
          }
        }
      } else {
        fail(`${loc}: unknown envelope kind "${msg.kind}"`);
      }
      messageCount += 1;
    }
  }

  for (const method of methods) {
    if (!seenMethods.has(method)) {
      fail(`Schema method "${method}" has no covering fixture in protocol/fixtures/*.json`);
    }
  }
  for (const event of events) {
    if (!seenEvents.has(event)) {
      fail(`Schema event "${event}" has no covering fixture in protocol/fixtures/*.json`);
    }
  }

  pass(
    `IPC v1 schema and ${fixtureFiles.length} fixtures (${messageCount} messages, ${seenMethods.size} methods, ${seenEvents.size} events) validated`,
  );
}

function checkAestheticRatchetV3() {
  const stylesDir = path.join(ROOT, 'extension', 'styles');
  if (!fs.existsSync(stylesDir)) {
    fail('Missing extension/styles/ directory');
    return;
  }

  const forbiddenRules = [
    { label: 'AI neon purple (#a855f7)', regex: /#a855f7\b/i },
    { label: 'AI neon pink (#ec4899)', regex: /#ec4899\b/i },
    { label: 'AI neon violet (#8b5cf6)', regex: /#8b5cf6\b/i },
    { label: 'AI neon magenta (#d946ef/#c026d3/#9333ea/#7c3aed/#f472b6)', regex: /#(d946ef|c026d3|9333ea|7c3aed|f472b6|e879f9)\b/i },
    { label: 'CSS gradient (linear/radial/conic-gradient forbidden by Aesthetic v3)', regex: /\b(linear|radial|conic)-gradient\s*\(/i },
  ];

  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }
  walk(stylesDir);

  if (files.length === 0) {
    fail('extension/styles/ contains no stylesheet files');
    return;
  }

  let violationCount = 0;
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, 'utf8');
    for (const rule of forbiddenRules) {
      if (rule.regex.test(content)) {
        fail(`Aesthetic v3 ratchet violation in ${rel}: ${rule.label}`);
        violationCount += 1;
      }
    }
  }

  if (violationCount === 0) {
    pass(`Aesthetic v3 ratchet clean across ${files.length} stylesheet file(s)`);
  }
}

function validatePoStrictJs(poPath) {
  const rel = path.relative(ROOT, poPath);
  const content = fs.readFileSync(poPath, 'utf8');
  const lines = content.split(/\r?\n/);

  let state = 'idle';
  let currentId = null;
  let currentStr = null;
  const seenIds = new Set();
  let hasHeader = false;
  let hasUtf8Charset = false;

  const parseQuoted = (raw, lineNo) => {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('"') || !trimmed.endsWith('"') || trimmed.length < 2) {
      fail(`${rel}:${lineNo}: expected double-quoted PO string`);
      return '';
    }
    try {
      return JSON.parse(trimmed);
    } catch {
      fail(`${rel}:${lineNo}: invalid escape or quote syntax in PO string`);
      return '';
    }
  };

  const flushEntry = (lineNo) => {
    if (currentId === null) {
      return;
    }
    if (currentStr === null) {
      fail(`${rel}:${lineNo}: msgid "${currentId}" is missing msgstr`);
    } else {
      if (seenIds.has(currentId)) {
        fail(`${rel}:${lineNo}: duplicate msgid "${currentId}"`);
      }
      seenIds.add(currentId);
      if (currentId === '') {
        hasHeader = true;
        if (/Content-Type:\s*text\/plain;\s*charset=UTF-8/i.test(currentStr)) {
          hasUtf8Charset = true;
        }
      }
    }
    currentId = null;
    currentStr = null;
    state = 'idle';
  };

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      flushEntry(lineNo);
      return;
    }
    if (trimmed.startsWith('#')) {
      return;
    }
    if (trimmed.startsWith('msgid ')) {
      flushEntry(lineNo);
      currentId = parseQuoted(trimmed.slice(6), lineNo);
      state = 'msgid';
      return;
    }
    if (trimmed.startsWith('msgstr ')) {
      if (currentId === null) {
        fail(`${rel}:${lineNo}: msgstr without preceding msgid`);
        return;
      }
      currentStr = parseQuoted(trimmed.slice(7), lineNo);
      state = 'msgstr';
      return;
    }
    if (trimmed.startsWith('"')) {
      const part = parseQuoted(trimmed, lineNo);
      if (state === 'msgid' && currentId !== null) {
        currentId += part;
      } else if (state === 'msgstr' && currentStr !== null) {
        currentStr += part;
      } else {
        fail(`${rel}:${lineNo}: unexpected continuation string`);
      }
      return;
    }
    fail(`${rel}:${lineNo}: unrecognized PO directive "${trimmed}"`);
  });

  flushEntry(lines.length);

  if (!hasHeader) {
    fail(`${rel}: missing gettext header (msgid "")`);
  }
  if (!hasUtf8Charset) {
    fail(`${rel}: header must declare Content-Type: text/plain; charset=UTF-8`);
  }
  if (seenIds.size < 2) {
    fail(`${rel}: catalog must contain at least one translated entry`);
  }
}

function checkPoCatalogs() {
  const poFiles = [path.join(ROOT, 'po', 'vi.po'), path.join(ROOT, 'po', 'en.po')];
  for (const poFile of poFiles) {
    if (!fs.existsSync(poFile)) {
      fail(`Missing translation catalog: ${path.relative(ROOT, poFile)}`);
      return;
    }
    validatePoStrictJs(poFile);
  }

  const msgfmtCheck = spawnSync('msgfmt', ['--version'], { encoding: 'utf8' });
  const hasMsgfmt = !msgfmtCheck.error && msgfmtCheck.status === 0;
  const requireMsgfmt =
    process.env.GITHUB_ACTIONS === 'true' ||
    process.env.NASU_REQUIRE_MSGFMT === '1';

  if (hasMsgfmt) {
    for (const poFile of poFiles) {
      const res = spawnSync('msgfmt', ['-c', '-o', '/dev/null', poFile], { encoding: 'utf8' });
      if (res.status !== 0) {
        fail(`msgfmt -c failed on ${path.relative(ROOT, poFile)}: ${(res.stderr || res.stdout || '').trim()}`);
      }
    }
    pass('po/vi.po and po/en.po validated with GNU msgfmt -c and strict JS parser');
  } else if (requireMsgfmt) {
    fail('msgfmt binary is required in CI/strict mode (install gettext)');
  } else {
    console.warn(
      '[hygiene] WARN: GNU msgfmt not installed locally; validated po/vi.po and po/en.po via strict JS parser (CI enforces GNU msgfmt -c).',
    );
    pass('po/vi.po and po/en.po passed strict JS syntax validation (local fallback)');
  }
}

checkMetadata();
checkGSettingsSchema();
checkTrackedSecretsAndJunk();
checkAgentsAndCiParity();
checkProtocolSchemaAndFixtures();
checkAestheticRatchetV3();
checkPoCatalogs();

if (failures.length > 0) {
  console.error(`[hygiene] FAILED with ${failures.length} error(s).`);
  process.exit(1);
}

console.log('[hygiene] All hygiene gates passed.');
