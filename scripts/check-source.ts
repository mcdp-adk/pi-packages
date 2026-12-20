// Checks the rules in CODING_STANDARDS.md that a pattern or byte inspection
// decides across the repository: a test reaches its package only through a pi
// SDK session (One seam), a comment names no ticket (Lasting behavior and its
// reason), and tracked text files are BOM-free UTF-8. Runs in `npm run lint`.
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';

const problems: string[] = [];
const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function checkDir(dir: string, isTestDir: boolean): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts')) continue;
    const file = join(dir, name);
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .forEach((line, index) => {
        const at = `${file}:${index + 1}`;
        if (isTestDir && /['"](?:\.\.\/)+src\//.test(line)) {
          problems.push(`${at}: a test imports src/ (One seam)`);
        }
        const comment = line.match(/(?:^|\s)\/\/(.*)$/)?.[1];
        if (comment) {
          const withoutUrls = comment.replace(/https?:\/\/\S+/g, '');
          if (/\bticket\b|#\d+/i.test(withoutUrls)) {
            problems.push(`${at}: a comment names a ticket (Lasting behavior and its reason)`);
          }
        }
      });
  }
}

function readHeaderBytes(file: string): Buffer {
  const fd = openSync(file, 'r');
  try {
    const header = Buffer.alloc(2);
    const read = readSync(fd, header, 0, 2, 0);
    return header.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

function isUtf16Bom(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
  );
}

function checkTrackedEncoding(): void {
  const output = execFileSync('git', ['ls-files', '--eol', '-z'], { encoding: 'utf8' });
  for (const entry of output.split('\0')) {
    if (!entry) continue;
    const tab = entry.indexOf('\t');
    if (tab === -1) continue;
    const meta = entry.slice(0, tab);
    const file = entry.slice(tab + 1);
    if (!existsSync(file)) continue;
    const isBinary = meta.includes('w/-text');
    if (isBinary) {
      if (isUtf16Bom(readHeaderBytes(file))) {
        problems.push(`${file}: UTF-16 BOM is not allowed (BOM-free UTF-8)`);
      }
      continue;
    }
    const raw = readFileSync(file);
    if (isUtf16Bom(raw)) {
      problems.push(`${file}: UTF-16 BOM is not allowed (BOM-free UTF-8)`);
      continue;
    }
    if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
      problems.push(`${file}: UTF-8 BOM is not allowed (BOM-free UTF-8)`);
      continue;
    }
    try {
      utf8Decoder.decode(raw);
    } catch {
      problems.push(`${file}: invalid UTF-8 byte sequence (BOM-free UTF-8)`);
    }
  }
}

if (existsSync('packages')) {
  for (const entry of readdirSync('packages', { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgDir = join('packages', entry.name);
    checkDir(join(pkgDir, 'src'), false);
    checkDir(join(pkgDir, 'test'), true);
  }
}
checkTrackedEncoding();

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
