#!/usr/bin/env node
/**
 * Credential-free static linter for Telegram Serverless (tgcloud) projects.
 * Targets @tgcloud/cli 0.2.0 / 0.3.0+ layout (`tgcloud/` directory, relative `.js` imports).
 *
 * Usage:
 *   node skills/telegram-serverless/scripts/lint-project.mjs [project-dir]
 */

import fs from 'node:fs';
import path from 'node:path';

const targetDir = path.resolve(process.argv[2] || '.');
const tgcloudDir = path.join(targetDir, 'tgcloud');

const errors = [];
const warnings = [];

const FLAT_DIRS = ['handlers', 'endpoints', 'tasks'];
const ALLOWED_SDK_SPECIFIERS = new Set([
  'sdk',
  'sdk/api',
  'sdk/db',
  'sdk/kv',
  'sdk/cache',
  'sdk/fetch',
  'sdk/tasks',
]);

const FORBIDDEN_PATTERNS = [
  { regex: /\bsetTimeout\s*\(/g, msg: 'setTimeout is unavailable in Telegram Serverless V8 isolates; use tasks.enqueue(..., { delay }) instead.' },
  { regex: /\bsetInterval\s*\(/g, msg: 'setInterval is unavailable in Telegram Serverless V8 isolates; use cron schedules in tgcloud.jsonc instead.' },
  { regex: /\bqueueMicrotask\s*\(/g, msg: 'Avoid queueMicrotask; unawaited background work is dropped when the handler returns.' },
  { regex: /\bprocess\.env\b/g, msg: 'process.env does not exist in Telegram Serverless V8 isolates.' },
  { regex: /\.references\s*\(/g, msg: 'Do not use .references() in SQLite schema.js; PRAGMA foreign_keys is disabled.' },
  { regex: /\beditRichMessage\s*\(/g, msg: 'No editRichMessage method exists; use api.editMessageText({ chat_id, message_id, rich_message: { blocks } }).' },
  { regex: /\bBuffer\.(from|alloc|concat)\b/g, msg: 'Node Buffer global is unavailable in Telegram Serverless V8 isolates; use Uint8Array / TextEncoder / TextDecoder.' },
];

const IMPORT_REGEX = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_REGEX = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const REQUIRE_REGEX = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function rel(filePath) {
  return path.relative(targetDir, filePath).replaceAll('\\', '/');
}

function addError(filePath, line, message) {
  errors.push(`${rel(filePath)}${line ? `:${line}` : ''} [ERROR] ${message}`);
}

function addWarning(filePath, line, message) {
  warnings.push(`${rel(filePath)}${line ? `:${line}` : ''} [WARN] ${message}`);
}

function lineOfIndex(content, index) {
  return content.slice(0, index).split('\n').length;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/.*$/gm, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

function walkJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

function checkLayout() {
  if (!fs.existsSync(targetDir)) {
    errors.push(`${targetDir} [ERROR] Project directory does not exist.`);
    return false;
  }

  // Flag legacy pre-0.2.0 root layout
  const legacyItems = ['schema.js', 'handlers', 'endpoints', 'lib'].filter((name) =>
    fs.existsSync(path.join(targetDir, name))
  );
  if (legacyItems.length > 0 && !fs.existsSync(tgcloudDir)) {
    errors.push(
      `[ERROR] Legacy pre-0.2.0 layout detected (${legacyItems.join(', ')} at project root). ` +
        `Run \`npx tgcloud upgrade\` to migrate backend modules under tgcloud/.`
    );
    return false;
  }

  if (!fs.existsSync(tgcloudDir)) {
    errors.push(`[ERROR] Missing tgcloud/ directory in ${targetDir}.`);
    return false;
  }

  // Flat directory rule for handlers/, endpoints/, tasks/
  for (const dirName of FLAT_DIRS) {
    const dirPath = path.join(tgcloudDir, dirName);
    if (!fs.existsSync(dirPath)) continue;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        addError(full, 0, `tgcloud/${dirName}/ must be flat (no subdirectories). Move shared helpers into tgcloud/lib/.`);
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        const content = fs.readFileSync(full, 'utf8').trim();
        if (dirName === 'handlers' && content.length === 0) {
          addWarning(full, 0, 'Empty handler file; remove unused handlers so Telegram does not register unnecessary update types.');
        }
      }
    }
  }

  // Warn about unexpected top-level .js files in tgcloud/
  for (const entry of fs.readdirSync(tgcloudDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js') && entry.name !== 'schema.js') {
      addWarning(
        path.join(tgcloudDir, entry.name),
        0,
        `Unexpected file in tgcloud/ root. Place shared modules in tgcloud/lib/, handlers in tgcloud/handlers/, endpoints in tgcloud/endpoints/, or tasks in tgcloud/tasks/.`
      );
    }
  }

  // Check for accidental .gitignore omissions
  const gitignorePath = path.join(targetDir, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const gi = fs.readFileSync(gitignorePath, 'utf8');
    if (!gi.includes('.tgcloud')) {
      addWarning(gitignorePath, 0, 'Add `.tgcloud/` to .gitignore so CLI credentials are never committed.');
    }
  } else {
    addWarning(targetDir, 0, 'Missing .gitignore (recommended entries: .tgcloud/, node_modules/).');
  }

  return true;
}

function checkImportSpecifier(filePath, spec, line) {
  if (spec.startsWith('node:')) {
    addError(filePath, line, `Node built-in import "${spec}" is not allowed in Telegram Serverless.`);
    return;
  }

  if (spec === 'sdk' || spec.startsWith('sdk/')) {
    if (!ALLOWED_SDK_SPECIFIERS.has(spec)) {
      addWarning(filePath, line, `Unrecognized SDK specifier "${spec}". Verify it exists in your @tgcloud/cli version.`);
    }
    return;
  }

  if (spec.startsWith('./') || spec.startsWith('../')) {
    if (!spec.endsWith('.js')) {
      addError(filePath, line, `Relative import "${spec}" must include explicit ".js" extension.`);
      return;
    }
    const resolved = path.resolve(path.dirname(filePath), spec);
    if (!resolved.startsWith(tgcloudDir + path.sep) && resolved !== tgcloudDir) {
      addError(filePath, line, `Import "${spec}" escapes tgcloud/ directory.`);
      return;
    }
    if (!fs.existsSync(resolved)) {
      addError(filePath, line, `Imported module "${spec}" does not exist (${rel(resolved)}).`);
    }
    return;
  }

  addError(
    filePath,
    line,
    `Bare import "${spec}" is not allowed (no npm packages or legacy bare paths in @tgcloud/cli >= 0.2.0). Use relative ".js" paths or "sdk/*".`
  );
}

function checkFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const code = stripComments(raw);
  const relPath = rel(filePath);

  // Check imports & exports
  for (const regex of [IMPORT_REGEX, DYNAMIC_IMPORT_REGEX]) {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(code)) !== null) {
      checkImportSpecifier(filePath, m[1], lineOfIndex(code, m.index));
    }
  }

  REQUIRE_REGEX.lastIndex = 0;
  let reqMatch;
  while ((reqMatch = REQUIRE_REGEX.exec(code)) !== null) {
    addError(filePath, lineOfIndex(code, reqMatch.index), `CommonJS require("${reqMatch[1]}") is not allowed; use ES module imports.`);
  }

  // Check forbidden APIs / patterns
  for (const { regex, msg } of FORBIDDEN_PATTERNS) {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(code)) !== null) {
      addError(filePath, lineOfIndex(code, m.index), msg);
    }
  }

  // Warn on Date.now() inside tasks.enqueue({ at: ... })
  if (/tasks\.enqueue\s*\([\s\S]{0,200}\bat\s*:\s*Date\.now\s*\(/.test(code)) {
    addError(filePath, 0, 'tasks.enqueue `{ at }` expects Unix SECONDS (or Date object), never Date.now() milliseconds.');
  }

  // Entry-point checks: handlers, endpoints, tasks must default-export a function
  const isEntryPoint =
    relPath.startsWith('tgcloud/handlers/') ||
    relPath.startsWith('tgcloud/endpoints/') ||
    relPath.startsWith('tgcloud/tasks/');
  if (isEntryPoint && code.trim().length > 0 && !/\bexport\s+default\b/.test(code)) {
    addError(filePath, 0, 'Handlers, endpoints, and tasks must have a default export function.');
  }

  // Warn about from_user (Python wrapper habit)
  if (/\.from_user\b/.test(code)) {
    addWarning(filePath, 0, 'Bot API raw JSON uses `.from`, not `.from_user` (which is a Python wrapper convention).');
  }

  // Check secrets/token-like literals
  if (/\bapp\d{4,}:[A-Za-z0-9_-]{10,}\b/.test(code)) {
    addError(filePath, 0, 'Possible hardcoded Telegram Serverless CLI token detected! Never commit tokens.');
  }
}

function checkConfig() {
  const jsoncPath = path.join(targetDir, 'tgcloud.jsonc');
  const jsonPath = path.join(targetDir, 'tgcloud.json');
  const cfgPath = fs.existsSync(jsoncPath) ? jsoncPath : fs.existsSync(jsonPath) ? jsonPath : null;
  if (!cfgPath) return;

  const raw = fs.readFileSync(cfgPath, 'utf8');
  const stripped = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/,\s*([}\]])/g, '$1');

  try {
    const cfg = JSON.parse(stripped);
    if (cfg.schedules && typeof cfg.schedules === 'object') {
      for (const [scheduleName, entry] of Object.entries(cfg.schedules)) {
        const taskName = typeof entry === 'string' ? scheduleName : entry?.task || scheduleName;
        const taskFile = path.join(tgcloudDir, 'tasks', `${taskName}.js`);
        if (!fs.existsSync(taskFile)) {
          addError(cfgPath, 0, `Schedule "${scheduleName}" references missing task file tgcloud/tasks/${taskName}.js.`);
        }
        const expr = typeof entry === 'string' ? entry : entry?.cron;
        if (typeof expr === 'string' && expr.trim().split(/\s+/).length !== 5) {
          addWarning(cfgPath, 0, `Schedule "${scheduleName}" cron expression "${expr}" should have 5 UTC fields.`);
        }
      }
    }
  } catch (err) {
    addError(cfgPath, 0, `Failed to parse config JSON/JSONC: ${err.message}`);
  }
}

if (checkLayout()) {
  const files = walkJsFiles(tgcloudDir);
  for (const file of files) {
    checkFile(file);
  }
  checkConfig();
}

for (const w of warnings) console.warn(w);
for (const e of errors) console.error(e);

if (errors.length > 0) {
  console.error(`\nLint failed: ${errors.length} error(s), ${warnings.length} warning(s).`);
  process.exit(1);
}

console.log(`Lint passed: 0 errors, ${warnings.length} warning(s).`);
