import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Pure Node.js GNU gettext PO -> binary MO (little-endian 0x950412de) compiler.
 * Used by scripts/dev-install.sh only as a standards-compliant fallback when
 * GNU `msgfmt` is not installed on the local machine.
 */

function parsePoString(raw, filePath, lineNo) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"') || trimmed.length < 2) {
    throw new Error(`${filePath}:${lineNo}: expected double-quoted PO string`);
  }
  return JSON.parse(trimmed);
}

export function parsePoFile(poPath) {
  const content = fs.readFileSync(poPath, 'utf8');
  const lines = content.split(/\r?\n/);

  const entries = new Map();
  let state = 'idle';
  let currentId = null;
  let currentStr = null;

  const flush = (lineNo) => {
    if (currentId === null) {
      return;
    }
    if (currentStr === null) {
      throw new Error(`${poPath}:${lineNo}: msgid "${currentId}" is missing msgstr`);
    }
    if (entries.has(currentId)) {
      throw new Error(`${poPath}:${lineNo}: duplicate msgid "${currentId}"`);
    }
    entries.set(currentId, currentStr);
    currentId = null;
    currentStr = null;
    state = 'idle';
  };

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      flush(lineNo);
      return;
    }
    if (trimmed.startsWith('#')) {
      return;
    }
    if (trimmed.startsWith('msgid ')) {
      flush(lineNo);
      currentId = parsePoString(trimmed.slice(6), poPath, lineNo);
      state = 'msgid';
      return;
    }
    if (trimmed.startsWith('msgstr ')) {
      if (currentId === null) {
        throw new Error(`${poPath}:${lineNo}: msgstr without preceding msgid`);
      }
      currentStr = parsePoString(trimmed.slice(7), poPath, lineNo);
      state = 'msgstr';
      return;
    }
    if (trimmed.startsWith('"')) {
      const part = parsePoString(trimmed, poPath, lineNo);
      if (state === 'msgid' && currentId !== null) {
        currentId += part;
      } else if (state === 'msgstr' && currentStr !== null) {
        currentStr += part;
      } else {
        throw new Error(`${poPath}:${lineNo}: unexpected continuation string`);
      }
      return;
    }
    throw new Error(`${poPath}:${lineNo}: unsupported PO directive "${trimmed}"`);
  });

  flush(lines.length);
  return entries;
}

export function encodeGnuMo(entriesMap) {
  // GNU gettext requires entries sorted lexicographically by raw UTF-8 msgid bytes.
  const pairs = [...entriesMap.entries()]
    .filter(([msgid, msgstr]) => msgid === '' || msgstr.length > 0)
    .map(([msgid, msgstr]) => ({
      idBuf: Buffer.from(msgid, 'utf8'),
      strBuf: Buffer.from(msgstr, 'utf8'),
    }))
    .sort((a, b) => Buffer.compare(a.idBuf, b.idBuf));

  const count = pairs.length;
  const headerSize = 28;
  const origTableOffset = headerSize;
  const transTableOffset = origTableOffset + count * 8;
  const stringDataStart = transTableOffset + count * 8;

  let totalBytes = stringDataStart;
  for (const pair of pairs) {
    totalBytes += pair.idBuf.length + 1 + pair.strBuf.length + 1;
  }

  const out = Buffer.alloc(totalBytes);
  // Header: magic, revision, N, O, T, S (hash size 0), H (hash offset 0)
  out.writeUInt32LE(0x950412de, 0);
  out.writeUInt32LE(0, 4);
  out.writeUInt32LE(count, 8);
  out.writeUInt32LE(origTableOffset, 12);
  out.writeUInt32LE(transTableOffset, 16);
  out.writeUInt32LE(0, 20);
  out.writeUInt32LE(0, 24);

  let dataCursor = stringDataStart;
  for (let i = 0; i < count; i += 1) {
    const pair = pairs[i];
    out.writeUInt32LE(pair.idBuf.length, origTableOffset + i * 8);
    out.writeUInt32LE(dataCursor, origTableOffset + i * 8 + 4);
    pair.idBuf.copy(out, dataCursor);
    out[dataCursor + pair.idBuf.length] = 0;
    dataCursor += pair.idBuf.length + 1;
  }

  for (let i = 0; i < count; i += 1) {
    const pair = pairs[i];
    out.writeUInt32LE(pair.strBuf.length, transTableOffset + i * 8);
    out.writeUInt32LE(dataCursor, transTableOffset + i * 8 + 4);
    pair.strBuf.copy(out, dataCursor);
    out[dataCursor + pair.strBuf.length] = 0;
    dataCursor += pair.strBuf.length + 1;
  }

  return out;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2) {
    console.error('Usage: node scripts/compile-po.mjs <input.po> <output.mo>');
    process.exit(2);
  }
  const [inputPath, outputPath] = args;
  const entries = parsePoFile(inputPath);
  const moBuffer = encodeGnuMo(entries);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, moBuffer);
}

main();
