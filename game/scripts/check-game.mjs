#!/usr/bin/env node
/**
 * Liko 2D 游戏静态与品质自检脚本（零依赖，可秒级运行）
 * 输出格式：[LEVEL][CODE] file(:line) | 原因 | 修复示例
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const SCENES_DIR = path.join(SRC_DIR, 'scenes');
const UI_DIR = path.join(SRC_DIR, 'ui');
const ASSETS_DIR = path.join(ROOT, 'assets');
const SOURCES_DIR = path.join(ROOT, 'docs', 'sources');

const PREFERRED_NODES = new Set([
  'Scene',
  'Container',
  'ParticleContainer',
  'Sprite',
  'Text',
  'Graphics',
  'TilingSprite',
  'NineSliceSprite',
  'Button',
  'ProgressBar',
  'Input',
  'PosterAnimation',
  'Video',
]);
const LEGACY_NODES = new Set(['AnimatedSprite']);
const BUILTIN_SCRIPTS = new Set(['RigidBody']);
const ALLOWED_NODE_KEYS = new Set([
  'id',
  'name',
  'type',
  'desc',
  'ref',
  'scripts',
  'props',
  'children',
  'templates',
  'fragments',
]);
const VALID_SHAPES = new Set(['circle', 'ellipse', 'rect', 'roundRect', 'line', 'polygon']);
const VALID_ASSET_TYPES = new Set([
  'image',
  'music',
  'sfx',
  'video',
  'posterAnimation',
  'atlas',
  'model3d',
]);

const ASSET_ID_RE = /^[a-z][a-z0-9-]*$/;
const ASSET_URI_TOKEN_RE = /assets:\/\/[^\s"'`<>()\\]+/g;
const ASSET_URI_STRICT_RE = /^assets:\/\/([a-z][a-z0-9-]*)(?:\/([a-z][a-z0-9-]*))?$/;
const ANNOTATION_URI_TOKEN_RE = /annotations:\/\/[^\s"'`<>()\\]+/g;
const ANNOTATION_URI_STRICT_RE = /^annotations:\/\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)$/;
const RHYTHM_URI_TOKEN_RE = /rhythms:\/\/[^\s"'`<>()\\]+/g;
const RHYTHM_URI_STRICT_RE = /^rhythms:\/\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)$/;
const BINARY_SOURCE_EXT_RE =
  /\.(?:png|jpe?g|webp|gif|bmp|ico|avif|mp4|mov|webm|mkv|avi|mp3|wav|ogg|m4a|aac|flac|zip|tar|gz|pdf)$/i;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

const errors = [];
const warnings = [];

function rel(filePath) {
  return path.relative(ROOT, filePath).replaceAll('\\', '/');
}

function addIssue(severity, code, file, line, reason, fix) {
  const entry = { severity, code, file: rel(file), line: line || 0, reason, fix };
  (severity === 'ERROR' ? errors : warnings).push(entry);
}

function walkFiles(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, ext));
    else if (!ext || full.endsWith(ext)) out.push(full);
  }
  return out.sort();
}

function findLine(content, pattern) {
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) return i + 1;
  }
  return 0;
}

function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isPositiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNumberPair(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1])
  );
}

function isAssetDescriptorFile(relPath) {
  return (
    relPath.startsWith('assets/') &&
    relPath.endsWith('.json') &&
    !relPath.endsWith('.annotation.json') &&
    !relPath.endsWith('.rhythm.json') &&
    relPath !== 'assets/lazy.json'
  );
}

// 1. 解析并校验 src/config.ts 视口与注册表
function extractObjectBlock(content, key) {
  const idx = content.search(new RegExp(`\\b${key}\\s*:\\s*\\{`));
  if (idx === -1) return '';
  const start = content.indexOf('{', idx);
  let depth = 0;
  for (let i = start; i < content.length; i++) {
    if (content[i] === '{') depth++;
    else if (content[i] === '}') {
      depth--;
      if (depth === 0) return content.slice(start + 1, i);
    }
  }
  return '';
}

function extractTopLevelKeys(block) {
  const keys = new Set();
  let depth = 0;
  let token = '';
  const flush = () => {
    const trimmed = token.trim();
    token = '';
    if (!trimmed) return;
    // 去掉行/块注释
    const cleaned = trimmed.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
    if (!cleaned) return;
    const colon = cleaned.indexOf(':');
    const head = (colon === -1 ? cleaned : cleaned.slice(0, colon)).trim();
    const m = head.match(/^['"]([^'"]+)['"]$|^([A-Za-z_$][\w$]*)$/);
    if (m) keys.add(m[1] || m[2]);
  };
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      flush();
    } else {
      token += ch;
    }
  }
  flush();
  return keys;
}

function extractTopLevelPropertyValue(block, key) {
  let depth = 0;
  let token = '';
  const parseEntry = (raw) => {
    const cleaned = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
    if (!cleaned) return null;
    const colon = cleaned.indexOf(':');
    if (colon === -1) return null;
    const head = cleaned.slice(0, colon).trim();
    const m = head.match(/^['"]([^'"]+)['"]$|^([A-Za-z_$][\w$]*)$/);
    const name = m ? m[1] || m[2] : null;
    return name === key ? cleaned.slice(colon + 1).trim() : null;
  };
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      const found = parseEntry(token);
      if (found !== null) return found;
      token = '';
    } else {
      token += ch;
    }
  }
  return parseEntry(token);
}

function resolvePositiveConfigNumber(content, block, key) {
  const raw = extractTopLevelPropertyValue(block, key);
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  }
  if (/^[A-Za-z_$][\w$]*$/.test(raw)) {
    const decl = content.match(new RegExp(`\\b(?:export\\s+)?(?:const|let)\\s+${raw}\\s*(?::\\s*number)?\\s*=\\s*(\\d+(?:\\.\\d+)?)\\b`));
    if (decl) {
      const num = Number(decl[1]);
      return Number.isFinite(num) && num > 0 ? num : null;
    }
  }
  return null;
}

function resolveStringConfigValue(cleanContent, rawExpr) {
  if (!rawExpr) return null;
  const trimmed = rawExpr.trim();
  const strMatch = trimmed.match(/^(['"`])([\s\S]*)\1$/);
  if (strMatch && !(strMatch[1] === '`' && strMatch[2].includes('${'))) {
    return strMatch[2];
  }
  if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) {
    const decl = cleanContent.match(
      new RegExp(`\\b(?:export\\s+)?(?:const|let)\\s+${trimmed}\\s*(?::\\s*string)?\\s*=\\s*(['"\`])([^'"\`]*)\\1`),
    );
    if (decl) return decl[2];
  }
  return null;
}

function splitTopLevelEntries(block) {
  const entries = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let token = '';
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (inSingle) {
      token += ch;
      if (ch === '\\' && i + 1 < block.length) {
        token += block[++i];
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      token += ch;
      if (ch === '\\' && i + 1 < block.length) {
        token += block[++i];
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inTemplate) {
      token += ch;
      if (ch === '\\' && i + 1 < block.length) {
        token += block[++i];
      } else if (ch === '`') {
        inTemplate = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      token += ch;
    } else if (ch === '"') {
      inDouble = true;
      token += ch;
    } else if (ch === '`') {
      inTemplate = true;
      token += ch;
    } else if (ch === '{' || ch === '[' || ch === '(') {
      depth++;
      token += ch;
    } else if (ch === '}' || ch === ']' || ch === ')') {
      depth = Math.max(0, depth - 1);
      token += ch;
    } else if (ch === ',' && depth === 0) {
      if (token.trim()) entries.push(token.trim());
      token = '';
    } else {
      token += ch;
    }
  }
  if (token.trim()) entries.push(token.trim());
  return entries;
}

function extractNormalizedSceneIds(cleanBlock) {
  const ids = new Set();
  for (const entry of splitTopLevelEntries(cleanBlock)) {
    const colon = entry.indexOf(':');
    const head = (colon === -1 ? entry : entry.slice(0, colon)).trim();
    const keyMatch = head.match(/^['"]([^'"]+)['"]$|^([A-Za-z_$][\w$]*)$/);
    if (!keyMatch) continue;
    const key = keyMatch[1] || keyMatch[2];
    const value = colon === -1 ? '' : entry.slice(colon + 1).trim();
    if (value.startsWith('{') && value.endsWith('}')) {
      const inner = value.slice(1, -1);
      const idRaw = extractTopLevelPropertyValue(inner, 'id');
      const idStr = idRaw ? idRaw.match(/^['"]([^'"]+)['"]$/) : null;
      ids.add(idStr ? idStr[1] : key);
    } else {
      ids.add(key);
    }
  }
  return ids;
}

function extractInitialSceneIds(cleanContent) {
  const decl = cleanContent.match(/\bexport\s+const\s+initialScenes\b[^=]*=\s*\[/);
  if (!decl || decl.index === undefined) return [];
  const start = decl.index + decl[0].length;
  let depth = 1;
  let i = start;
  while (i < cleanContent.length && depth > 0) {
    if (cleanContent[i] === '[') depth++;
    else if (cleanContent[i] === ']') depth--;
    i++;
  }
  const body = cleanContent.slice(start, Math.max(start, i - 1));
  const ids = [];
  for (const item of splitTopLevelEntries(body)) {
    const strMatch = item.match(/^['"]([^'"]+)['"]$/);
    if (strMatch) ids.push(strMatch[1]);
  }
  return ids;
}

function parseConfig() {
  const configFile = path.join(SRC_DIR, 'config.ts');
  if (!fs.existsSync(configFile)) {
    addIssue(
      'ERROR',
      'CONFIG_MISSING',
      configFile,
      0,
      '缺少 src/config.ts。',
      '导出 defineGameConfig({ app, fragments, scripts, scenes, popups, events, data, dataSchema })。',
    );
    return {
      appWidth: null,
      appHeight: null,
      initialScenes: new Set(),
      scripts: new Set(),
      scenes: new Set(),
      popups: new Set(),
      fragments: new Set(),
      dataKeys: new Set(),
      physicsEnabled: false,
    };
  }

  const content = fs.readFileSync(configFile, 'utf8');
  const clean = stripCommentsPreserveOffsets(content);
  const appBlock = extractObjectBlock(clean, 'app');
  const appWidth = resolvePositiveConfigNumber(clean, appBlock, 'width');
  const appHeight = resolvePositiveConfigNumber(clean, appBlock, 'height');
  if (appWidth === null || appHeight === null) {
    addIssue(
      'ERROR',
      'CONFIG_VIEWPORT_INVALID',
      configFile,
      findLine(content, /\bapp\s*:/),
      'config.app 必须提供正数 width 与 height（数值字面量或同文件顶层数值常量）作为引擎唯一视口真源。',
      'app: { width: 1920, height: 1088, ... }',
    );
  }

  const loadingBgDecl = clean.match(/\bexport\s+const\s+loadingBackground\b[^=]*=\s*([^;\n]+)/);
  const loadingBgValue = resolveStringConfigValue(clean, loadingBgDecl ? loadingBgDecl[1] : '');
  if (loadingBgValue && /\bassets:\/\//.test(loadingBgValue)) {
    addIssue(
      'ERROR',
      'CONFIG_LOADING_BG_ASSET_URI',
      configFile,
      findLine(content, /\bloadingBackground\b/),
      'loadingBackground 禁止使用 assets:// URI（Loading 阶段资产系统尚未就绪）。',
      '改用纯色、CSS 渐变或完整 https://... URL。',
    );
  }

  const appBgRaw = extractTopLevelPropertyValue(appBlock, 'backgroundColor');
  const appBgValue = resolveStringConfigValue(clean, appBgRaw);
  if (appBgValue && (/\bgradient\s*\(/i.test(appBgValue) || /\burl\s*\(/i.test(appBgValue) || /\bassets:\/\//.test(appBgValue))) {
    addIssue(
      'ERROR',
      'CONFIG_APP_BG_INVALID',
      configFile,
      findLine(content, /\bbackgroundColor\s*:/),
      `config.app.backgroundColor 收到非纯色值 ("${appBgValue.slice(0, 48)}")，PixiJS 渲染器仅支持合法纯色。`,
      '将 config.app.backgroundColor 单独设为匹配的纯色（如 "#141923"），不要把 CSS 渐变或 url(...) 传给 PixiJS。',
    );
  }

  const scriptBlock = extractObjectBlock(clean, 'scripts');
  const fragmentBlock = extractObjectBlock(clean, 'fragments');
  const sceneBlock = extractObjectBlock(clean, 'scenes');
  const popupBlock = extractObjectBlock(clean, 'popups');
  const dataBlock = extractObjectBlock(clean, 'data');

  const scripts = extractTopLevelKeys(scriptBlock);
  const fragments = extractTopLevelKeys(fragmentBlock);
  const scenes = extractNormalizedSceneIds(sceneBlock);
  const popups = extractNormalizedSceneIds(popupBlock);
  const showableIds = new Set([...scenes, ...popups]);
  const initialSceneList = extractInitialSceneIds(clean);
  const initialScenes = new Set(initialSceneList);
  for (const sceneId of initialSceneList) {
    if (!showableIds.has(sceneId)) {
      addIssue(
        'ERROR',
        'CONFIG_INITIAL_SCENE_MISSING',
        configFile,
        findLine(content, /\binitialScenes\b/),
        `initialScenes 中的 "${sceneId}" 未在 config.scenes 或 config.popups 中注册，启动显示首屏时会抛错。`,
        `核对拼写，或在 config.scenes / config.popups 中注册 id 为 "${sceneId}" 的条目。`,
      );
    }
  }
  const dataKeys = extractTopLevelKeys(dataBlock);

  const physicsEnabled = /physics\s*:\s*\{[\s\S]*?enabled\s*:\s*true/.test(clean);
  return { appWidth, appHeight, initialScenes, scripts, scenes, popups, fragments, dataKeys, physicsEnabled };
}

function loadManifestValidators() {
  for (const base of [path.join(ROOT, 'package.json'), import.meta.url]) {
    try {
      const req = createRequire(base);
      const mod = req('@seastar/game-asset-manifest');
      if (
        typeof mod?.parseImageSemanticAnnotationFile === 'function' &&
        typeof mod?.parseMusicRhythmFile === 'function' &&
        typeof mod?.validateAssetDescriptor === 'function'
      ) {
        return mod;
      }
    } catch {
      // 未安装依赖时自动回退到内置轻量校验，保持脚本零依赖可运行
    }
  }
  return null;
}

function validateAnnotationFallback(relPath, expectedId, raw) {
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    throw new Error(`${relPath}: invalid JSON: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`${relPath}: image semantic annotation must be an object`);
  }
  if (doc.version !== 1) throw new Error(`${relPath}: version must be 1`);
  if (typeof doc.id !== 'string' || doc.id !== expectedId) {
    throw new Error(`${relPath}: annotation id "${doc.id ?? ''}" must match filename "${expectedId}"`);
  }
  if (typeof doc.semantic !== 'string' || !doc.semantic.trim()) {
    throw new Error(`${relPath}: semantic must be a non-empty string`);
  }
  if (
    !doc.space ||
    typeof doc.space !== 'object' ||
    doc.space.kind !== 'image-pixel' ||
    !isPositiveNumber(doc.space.width) ||
    !isPositiveNumber(doc.space.height)
  ) {
    throw new Error(`${relPath}: space must have kind "image-pixel" and positive width/height`);
  }
  if (doc.geometry !== undefined) {
    if (!doc.geometry || typeof doc.geometry !== 'object' || !['point-set', 'polyline', 'region'].includes(doc.geometry.kind)) {
      throw new Error(`${relPath}: geometry.kind must be point-set, polyline or region`);
    }
  }
  return doc;
}

function validateRhythmFallback(relPath, expectedId, raw) {
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    throw new Error(`${relPath}: invalid JSON: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`${relPath}: music rhythm must be an object`);
  }
  if (doc.version !== 1) throw new Error(`${relPath}: version must be 1`);
  if (typeof doc.id !== 'string' || doc.id !== expectedId) {
    throw new Error(`${relPath}: rhythm id "${doc.id ?? ''}" must match filename "${expectedId}"`);
  }
  if (doc.timeBase !== 'beat') throw new Error(`${relPath}: timeBase must be beat`);
  if (
    !doc.target ||
    typeof doc.target !== 'object' ||
    !isPositiveNumber(doc.target.durationSeconds) ||
    !isPositiveNumber(doc.target.bpm)
  ) {
    throw new Error(`${relPath}: target.durationSeconds and target.bpm must be positive`);
  }
  if (!Array.isArray(doc.tracks) || doc.tracks.length === 0) {
    throw new Error(`${relPath}: tracks must be a non-empty array`);
  }
  if (!Array.isArray(doc.events)) {
    throw new Error(`${relPath}: events must be an array`);
  }
  return doc;
}

// 2. 预扫描并校验 assets/**/*.json（对齐 @seastar/game-asset-manifest）
function loadAndValidateAssets() {
  const descriptors = new Map();
  const annotations = new Map();
  const rhythms = new Map();
  const lazyIds = new Set();
  if (!fs.existsSync(ASSETS_DIR)) return { descriptors, annotations, rhythms, lazyIds };

  const manifestValidators = loadManifestValidators();

  for (const file of walkFiles(ASSETS_DIR, '.json')) {
    const relPath = rel(file);
    if (relPath === 'assets/lazy.json') {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string' && ASSET_ID_RE.test(item))) {
          addIssue(
            'ERROR',
            'ASSET_LAZY_CONFIG_INVALID',
            file,
            0,
            'assets/lazy.json 必须是合法 kebab-case 资产 ID 字符串数组。',
            '写成如 ["stage-02-bg", "boss-cg"]。',
          );
        } else {
          for (const id of parsed) lazyIds.add(id);
        }
      } catch (err) {
        addIssue('ERROR', 'ASSET_LAZY_CONFIG_INVALID', file, 0, `assets/lazy.json 解析失败：${err.message}`, '修复 assets/lazy.json 的 JSON 语法。');
      }
      continue;
    }
    const annotMatch = relPath.match(/^assets\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)\.annotation\.json$/);
    if (annotMatch) {
      const raw = fs.readFileSync(file, 'utf8');
      let doc = null;
      try {
        doc = manifestValidators
          ? manifestValidators.parseImageSemanticAnnotationFile(relPath, raw).annotation
          : validateAnnotationFallback(relPath, annotMatch[2], raw);
      } catch (err) {
        addIssue(
          'ERROR',
          'ASSET_ANNOTATION_INVALID',
          file,
          0,
          `语义标注文件校验失败：${err.message}`,
          '通过 liko-assets（<hub-cli> annotate）重新生成或按 @seastar/game-asset-manifest 规范修复该标注文件。',
        );
      }
      annotations.set(`${annotMatch[1]}/${annotMatch[2]}`, { assetId: annotMatch[1], name: annotMatch[2], file, doc });
      continue;
    }
    const rhythmMatch = relPath.match(/^assets\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)\.rhythm\.json$/);
    if (rhythmMatch) {
      const raw = fs.readFileSync(file, 'utf8');
      let doc = null;
      try {
        doc = manifestValidators
          ? manifestValidators.parseMusicRhythmFile(relPath, raw).rhythm
          : validateRhythmFallback(relPath, rhythmMatch[2], raw);
      } catch (err) {
        addIssue(
          'ERROR',
          'ASSET_RHYTHM_INVALID',
          file,
          0,
          `音游谱面文件校验失败：${err.message}`,
          '通过 liko-assets 重新生成或按 @seastar/game-asset-manifest 规范修复该谱面文件。',
        );
      }
      rhythms.set(`${rhythmMatch[1]}/${rhythmMatch[2]}`, { assetId: rhythmMatch[1], name: rhythmMatch[2], file, doc });
      continue;
    }
    if (!isAssetDescriptorFile(relPath)) continue;

    const withoutPrefix = relPath.slice('assets/'.length);
    const assetId = withoutPrefix.slice(0, -'.json'.length);
    if (!ASSET_ID_RE.test(assetId)) {
      addIssue(
        'ERROR',
        'ASSET_ID_INVALID',
        file,
        0,
        `资产文件名 "${relPath}" 不合法（ID "${assetId}" 须全小写 kebab-case，且不支持子目录或 .action.json）。`,
        '将成品 descriptor 重命名为 assets/<kebab-case>.json（如 assets/bg-gate.json）；不要把待生成规格放进 assets/。',
      );
      continue;
    }

    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      addIssue('ERROR', 'ASSET_JSON_SYNTAX', file, 0, `资产 JSON 解析失败：${err.message}`, '修复该资产 JSON 语法。');
      continue;
    }

    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      addIssue('ERROR', 'ASSET_DESCRIPTOR_INVALID', file, 0, '资产 descriptor 必须是 JSON 对象。', '写入符合 @seastar/game-asset-manifest 规范的 descriptor 对象。');
      continue;
    }

    if ('gen' in doc && doc.version !== 1) {
      addIssue(
        'ERROR',
        'ASSET_SPEC_IN_ASSETS_DIR',
        file,
        0,
        '检测到待生成规格（含 gen 块且非 version=1 descriptor）被放入 assets/，会导致 Vite 构建失败。',
        `删除 assets/ 中的待生成规格，仅由素材工具在成品采用后向 assets/${assetId}.json 写入合规 descriptor。`,
      );
      continue;
    }

    const errorsBefore = errors.length;
    if (doc.version !== 1 || !VALID_ASSET_TYPES.has(doc.type)) {
      addIssue(
        'ERROR',
        'ASSET_DESCRIPTOR_INVALID',
        file,
        0,
        `资产 descriptor 需 version: 1 且 type 属于 ${[...VALID_ASSET_TYPES].join('/')}。`,
        '设置 "version": 1 与合法 "type"（如 "image" / "posterAnimation" / "music" / "sfx"）。',
      );
    }
    if (!isHttpUrl(doc.url)) {
      addIssue(
        'ERROR',
        'ASSET_DESCRIPTOR_URL_INVALID',
        file,
        0,
        '资产 descriptor.url 必须是绝对 http(s):// URL。',
        '填写素材生成并上传后的完整 https://... 地址。',
      );
    }
    if (typeof doc.description !== 'string' || !doc.description.trim()) {
      addIssue(
        'ERROR',
        'ASSET_DESCRIPTOR_DESCRIPTION_INVALID',
        file,
        0,
        '资产 descriptor.description 必须为非空字符串。',
        '补充简短的 "description" 字段描述资产内容。',
      );
    }

    const meta = doc.meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
      addIssue('ERROR', 'ASSET_DESCRIPTOR_META_INVALID', file, 0, '资产 descriptor.meta 必须是对象。', '补充 "meta": { "width": ..., "height": ... }。');
    } else {
      if (['image', 'video', 'atlas', 'posterAnimation'].includes(doc.type)) {
        if (!isPositiveNumber(meta.width) || !isPositiveNumber(meta.height)) {
          addIssue(
            'ERROR',
            'ASSET_DESCRIPTOR_SIZE_INVALID',
            file,
            0,
            `${doc.type} 资产 meta.width / meta.height 必须为正数。`,
            '回填实测图片宽高至 meta.width 与 meta.height。',
          );
        }
      }
      if (['music', 'sfx', 'video'].includes(doc.type) && !isPositiveNumber(meta.duration)) {
        addIssue(
          'ERROR',
          'ASSET_DESCRIPTOR_DURATION_INVALID',
          file,
          0,
          `${doc.type} 资产 meta.duration 必须为正数（秒）。`,
          '回填实测音频/视频时长（秒）至 meta.duration。',
        );
      }
      if (doc.type === 'posterAnimation') {
        if (!Array.isArray(meta.actions) || meta.actions.length === 0) {
          addIssue(
            'ERROR',
            'ANIMATION_DESCRIPTOR_ACTIONS_INVALID',
            file,
            0,
            `${doc.type} 资产 meta.actions 必须为非空数组。`,
            '按 [{ "id": "idle", "url": "https://...", "offset": [x, y], "duration": 1.0 }] 填写动作列表。',
          );
        } else {
          for (const act of meta.actions) {
            if (
              !act ||
              typeof act !== 'object' ||
              typeof act.id !== 'string' ||
              !ASSET_ID_RE.test(act.id) ||
              !isHttpUrl(act.url) ||
              !isNumberPair(act.offset) ||
              !isPositiveNumber(act.duration)
            ) {
              addIssue(
                'ERROR',
                'ANIMATION_DESCRIPTOR_ACTION_INVALID',
                file,
                0,
                `动作条目 "${act?.id || '?'}" 格式不合法。`,
                '每个动作须含 kebab-case id、绝对 http(s) url、二元数值 offset 与正数 duration。',
              );
            }
          }
        }
      }
    }

    if (manifestValidators && errors.length === errorsBefore) {
      try {
        manifestValidators.validateAssetDescriptor(structuredClone(doc), relPath);
      } catch (err) {
        addIssue(
          'ERROR',
          'ASSET_DESCRIPTOR_INVALID',
          file,
          0,
          `资产 descriptor 清单校验失败：${err.message}`,
          '按 @seastar/game-asset-manifest 规范修复该 descriptor。',
        );
      }
    }

    descriptors.set(assetId, doc);
  }

  return { descriptors, annotations, rhythms, lazyIds };
}

function recordAssetUrisFromString(text, file, line, referenced) {
  for (const m of text.matchAll(ASSET_URI_TOKEN_RE)) {
    const uri = m[0];
    const strict = uri.match(ASSET_URI_STRICT_RE);
    if (!strict) {
      addIssue(
        'ERROR',
        'ASSET_URI_INVALID',
        file,
        line,
        `非法资产 URI "${uri}"（ID 与动作名仅允许全小写 kebab-case：^[a-z][a-z0-9-]*$）。`,
        '将下划线/大写改为 kebab-case，如 assets://bg-gate 或 assets://hero/idle。',
      );
      continue;
    }
    const key = strict[2] ? `${strict[1]}/${strict[2]}` : strict[1];
    if (!referenced.assets.has(key)) {
      referenced.assets.set(key, { assetId: strict[1], actionId: strict[2] || null, file, line });
    }
  }
  for (const m of text.matchAll(ANNOTATION_URI_TOKEN_RE)) {
    const uri = m[0];
    const strict = uri.match(ANNOTATION_URI_STRICT_RE);
    if (!strict) {
      addIssue(
        'ERROR',
        'ANNOTATION_URI_INVALID',
        file,
        line,
        `非法标注 URI "${uri}"（须为 annotations://<kebab-id>/<kebab-name>）。`,
        '使用如 annotations://billiard-table/pocket-tl。',
      );
      continue;
    }
    const key = `${strict[1]}/${strict[2]}`;
    if (!referenced.annotations.has(key)) {
      referenced.annotations.set(key, { assetId: strict[1], name: strict[2], file, line });
    }
  }
  for (const m of text.matchAll(RHYTHM_URI_TOKEN_RE)) {
    const uri = m[0];
    const strict = uri.match(RHYTHM_URI_STRICT_RE);
    if (!strict) {
      addIssue(
        'ERROR',
        'RHYTHM_URI_INVALID',
        file,
        line,
        `非法谱面 URI "${uri}"（须为 rhythms://<kebab-id>/<kebab-rhythm-id>）。`,
        '使用如 rhythms://stage-theme/main-chart。',
      );
      continue;
    }
    const key = `${strict[1]}/${strict[2]}`;
    if (!referenced.rhythms.has(key)) {
      referenced.rhythms.set(key, { assetId: strict[1], name: strict[2], file, line });
    }
  }
}

// 3. 校验 src/scenes/**/*.json（含 Fragment 合并、PosterAnimation 与脚本挂载 ref 作用域收集）
function checkScenes(cfg, descriptors, referencedAssets) {
  const files = walkFiles(SCENES_DIR, '.json');
  const documents = new Map();
  let hasRigidBody = false;
  const rawScriptMounts = [];
  const mountedScriptKeys = new Set();
  const sceneStaticRefsByFile = new Map();
  const fragmentConsumers = new Map();

  for (const file of files) {
    try {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        addIssue('ERROR', 'SCENE_DOCUMENT_INVALID', file, 0, '场景或碎片文件根结构必须是 JSON 对象。', '使用 Scene 对象或 { "templates": [...] } 碎片对象。');
        continue;
      }
      documents.set(file, doc);
    } catch (err) {
      addIssue('ERROR', 'SCENE_JSON_SYNTAX', file, 0, `JSON 解析失败：${err.message}`, '修复该场景 JSON 语法错误。');
    }
  }

  // 只从场景实例树收集挂载。与 Liko 一致，实例显式提供的数组覆盖模板默认值。
  const collectSceneScripts = (node, templatesByName, seen = new Set()) => {
    if (!node || seen.has(node)) return;
    seen.add(node);
    const template = templatesByName.get(node.type);
    const scripts = node.scripts ?? template?.scripts;
    if (Array.isArray(scripts)) {
      for (const s of scripts) {
        if (cfg.scripts.has(s?.script)) mountedScriptKeys.add(s.script);
      }
    }
    const children = node.children ?? template?.children;
    if (Array.isArray(children)) {
      for (const child of children) collectSceneScripts(child, templatesByName, seen);
    }
  };

  const collectSubtreeRefs = (node, templatesByName, visited = new Set()) => {
    const refs = new Set();
    if (!node || typeof node !== 'object' || Array.isArray(node)) return refs;
    if (typeof node.ref === 'string' && node.ref) refs.add(node.ref);
    if (typeof node.type === 'string' && templatesByName.has(node.type) && !visited.has(node.type)) {
      const nextVisited = new Set(visited);
      nextVisited.add(node.type);
      for (const r of collectSubtreeRefs(templatesByName.get(node.type), templatesByName, nextVisited)) {
        refs.add(r);
      }
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        for (const r of collectSubtreeRefs(child, templatesByName, visited)) refs.add(r);
      }
    }
    return refs;
  };

  const collectAssetUris = (val, file) => {
    if (typeof val === 'string') {
      recordAssetUrisFromString(val, file, 0, referencedAssets);
      if (/^https?:\/\//.test(val)) {
        addIssue(
          'ERROR',
          'SCENE_HTTP_URL',
          file,
          0,
          `场景中存在外部 HTTP URL "${val}"。`,
          '改用静态 assets://<kebab-id> 引用，并确保对应资产已在 assets/ 登记。',
        );
      }
    } else if (Array.isArray(val)) {
      for (const item of val) collectAssetUris(item, file);
    } else if (val && typeof val === 'object') {
      for (const v of Object.values(val)) collectAssetUris(v, file);
    }
  };

  const checkAnimationNode = (file, node, props, nodePath) => {
    if (node.type !== 'PosterAnimation') return;
    if (props?.url !== undefined) {
      // bind() 从主资产和同源扩展资产的 manifest 读取动作，默认停在海报态。
      const { url, include = [], extraActions = {}, currentAction, autoPlay, initialState } = props;
      const invalid = (reason) => addIssue(
        'ERROR', 'ANIMATION_BIND_INVALID', file, 0, `${nodePath} ${reason}`,
        '用 url 指向 posterAnimation 主资产，include 合并同源资产，extraActions 映射动作 URI。旧格式单独使用 poster 和 actions。',
      );
      if (props.poster !== undefined || props.actions !== undefined) invalid('不能混用 url 和手动 poster/actions。');
      if (!Array.isArray(include) || !extraActions || typeof extraActions !== 'object' || Array.isArray(extraActions)) {
        return invalid('include 应为数组，extraActions 应为对象。');
      }
      const names = new Set();
      let base;
      const readPoster = (uri, action = false) => {
        const match = typeof uri === 'string' && uri.match(ASSET_URI_STRICT_RE);
        const desc = match && descriptors.get(match[1]);
        if (desc?.type !== 'posterAnimation' || Boolean(match[2]) !== action) {
          invalid(`无效的${action ? '动作' : '海报'} URI：${uri}。`);
          return;
        }
        if (action && (!Array.isArray(desc.meta?.actions) || !desc.meta.actions.some((item) => item?.id === match[2]))) {
          invalid(`动作 URI "${uri}" 在 assets/${match[1]}.json 中不存在动作 "${match[2]}"。`);
          return;
        }
        if (base && (base.url !== desc.url || base.meta?.width !== desc.meta?.width ||
          base.meta?.height !== desc.meta?.height ||
          (base.meta?.facing && desc.meta?.facing && base.meta.facing !== desc.meta.facing))) {
          invalid(`${uri} 与主资产的海报来源、尺寸或朝向不一致。`);
        }
        return desc;
      };
      base = readPoster(url);
      for (const desc of [base, ...include.map((uri) => readPoster(uri))]) {
        if (Array.isArray(desc?.meta?.actions)) {
          for (const item of desc.meta.actions) {
            if (typeof item?.id === 'string' && item.id) names.add(item.id);
          }
        }
      }
      for (const [key, uri] of Object.entries(extraActions)) {
        if (!key.trim()) {
          invalid('extraActions 动作名不能为空。');
          continue;
        }
        if (readPoster(uri, true)) names.add(key);
      }
      if (base && names.size === 0) invalid('未绑定任何可用动作。');
      if (currentAction !== undefined && !names.has(currentAction)) invalid('currentAction 不在绑定的动作中。');
      if (initialState !== undefined && !['poster', 'action'].includes(initialState)) invalid('initialState 应为 poster 或 action。');
      if (autoPlay !== undefined && typeof autoPlay !== 'boolean') invalid('autoPlay 应为布尔值。');
      return;
    }
    const poster = props?.poster;
    const posterMatch = typeof poster?.url === 'string' ? poster.url.match(ASSET_URI_STRICT_RE) : null;
    if (!posterMatch || posterMatch[2]) {
      addIssue(
        'ERROR',
        'ANIMATION_POSTER_INVALID',
        file,
        0,
        `${nodePath}.props 缺少海报动画绑定（推荐使用 url: "assets://<kebab-id>"，或旧版 poster.url）。`,
        '推荐："url": "assets://hero-motion", "fit": { "height": 196 }；旧版："poster": { "url": "assets://hero", "width": 80, "height": 128 }',
      );
    } else {
      if (!isPositiveNumber(poster?.width) || !isPositiveNumber(poster?.height)) {
        addIssue(
          'ERROR',
          'ANIMATION_POSTER_SIZE_INVALID',
          file,
          0,
          `${nodePath}.props.poster 缺少正数 width/height。`,
          'poster.width 与 poster.height 须原样取自 assets/<id>.json 的 meta.width/height。',
        );
      } else {
        const desc = descriptors.get(posterMatch[1]);
        if (desc?.meta && (poster.width !== desc.meta.width || poster.height !== desc.meta.height)) {
          addIssue(
            'ERROR',
            'ANIMATION_POSTER_SIZE_MISMATCH',
            file,
            0,
            `${nodePath}.props.poster 尺寸 (${poster.width}x${poster.height}) 与 descriptor meta (${desc.meta.width}x${desc.meta.height}) 不一致。`,
            `将 poster 尺寸改为 ${desc.meta.width}x${desc.meta.height}，显示缩放写在节点根 props.width/height。`,
          );
        }
      }
    }

    const actions = props?.actions;
    const posterDesc = posterMatch && !posterMatch[2] ? descriptors.get(posterMatch[1]) : null;
    const descActionsById = new Map();
    if (posterDesc?.type === 'posterAnimation' && Array.isArray(posterDesc.meta?.actions)) {
      for (const item of posterDesc.meta.actions) {
        if (item && typeof item === 'object' && typeof item.id === 'string') {
          descActionsById.set(item.id, item);
        }
      }
    }
    if (!actions || typeof actions !== 'object' || Array.isArray(actions) || Object.keys(actions).length === 0) {
      addIssue(
        'ERROR',
        'ANIMATION_ACTIONS_EMPTY',
        file,
        0,
        `${nodePath}.props.actions 不能为空。`,
        '至少声明一个动作映射，offset 原样取自 assets/<id>.json 的 meta.actions[].offset，如 "walk": { "url": "assets://hero/walk", "offset": [ox, oy] }。',
      );
    } else {
      for (const [actId, act] of Object.entries(actions)) {
        const descAct = descActionsById.get(actId);
        const expectedOffsetHint = isNumberPair(descAct?.offset)
          ? `[${descAct.offset[0]}, ${descAct.offset[1]}]`
          : '[ox, oy]';
        if (!ASSET_ID_RE.test(actId) || (poster?.url && act?.url !== `${poster.url}/${actId}`)) {
          addIssue(
            'ERROR',
            'ANIMATION_ACTION_URI_INVALID',
            file,
            0,
            `${nodePath}.props.actions.${actId}.url 须为 "${poster?.url || 'assets://<id>'}/${actId}"。`,
            `"${actId}": { "url": "${poster?.url || 'assets://<id>'}/${actId}", "offset": ${expectedOffsetHint} }`,
          );
        }
        if (act && typeof act === 'object' && !Array.isArray(act)) {
          const forbidden = ['fps', 'loop', 'duration', 'frameRate', 'muted'].filter((k) => k in act);
          if (forbidden.length > 0) {
            addIssue(
              'ERROR',
              'ANIMATION_ACTION_FORBIDDEN_PROP',
              file,
              0,
              `${nodePath}.props.actions.${actId} 不允许写 ${forbidden.join('/')}（应由图集元数据自动提供）。`,
              `每个动作仅保留 { "url": "assets://<id>/<action>", "offset": ${expectedOffsetHint} }。`,
            );
          }
          if (descAct && isNumberPair(descAct.offset)) {
            const actualOffset = act.offset;
            const offsetMatches =
              isNumberPair(actualOffset) &&
              Math.abs(actualOffset[0] - descAct.offset[0]) <= 1 &&
              Math.abs(actualOffset[1] - descAct.offset[1]) <= 1;
            if (!offsetMatches) {
              const actualStr = isNumberPair(actualOffset)
                ? `[${actualOffset[0]}, ${actualOffset[1]}]`
                : String(actualOffset);
              addIssue(
                'ERROR',
                'ANIMATION_ACTION_OFFSET_MISMATCH',
                file,
                0,
                `${nodePath}.props.actions.${actId}.offset (${actualStr}) 与 descriptor (${expectedOffsetHint}) 不一致，会导致动作播放错位跳动。`,
                `将 offset 设为 assets/${posterMatch[1]}.json 中该动作的原值 ${expectedOffsetHint}。`,
              );
            }
          }
        }
      }
      if (!props?.currentAction || !actions[props.currentAction]) {
        addIssue('ERROR', 'ANIMATION_CURRENT_ACTION_INVALID', file, 0, `${nodePath}.props.currentAction 必须指向 actions 中存在的动作。`, '设置 "currentAction": "<已声明动作名>"。');
      }
    }

    if (typeof props?.autoPlay !== 'boolean') {
      addIssue('ERROR', 'ANIMATION_AUTOPLAY_REQUIRED', file, 0, `${nodePath}.props.autoPlay 必须显式设为布尔值。`, '添加 "autoPlay": true 或 false。');
    }
  };

  const checkNode = (file, node, ctx, nodePath) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      addIssue('ERROR', 'SCENE_NODE_INVALID', file, 0, `${nodePath} 不是合法对象。`, '节点须为 JSON 对象。');
      return;
    }

    for (const key of Object.keys(node)) {
      if (!ALLOWED_NODE_KEYS.has(key)) {
        const fix =
          key === 'script'
            ? '挂载脚本须用节点根层数组字段 "scripts": [{ "id": "game-director", "script": "scripts/GameScript.ts" }]（与 type、props 同级）。'
            : '节点根字段仅限 id/name/type/desc/ref/scripts/props/children/templates/fragments，视觉属性请放 props。';
        addIssue(
          'ERROR',
          'SCENE_UNKNOWN_ROOT_KEY',
          file,
          0,
          `${nodePath} 含非法根字段 "${key}"。`,
          fix,
        );
      }
    }

    const props = node.props && typeof node.props === 'object' && !Array.isArray(node.props) ? node.props : null;
    if (props && 'ref' in props) {
      addIssue('ERROR', 'SCENE_REF_IN_PROPS', file, 0, `${nodePath} 将 ref 写进了 props。`, '将 "ref": "..." 移到节点根层与 "type"、"props" 同级，Script.useRef 才能绑定。');
    }
    if (props && 'scripts' in props) {
      addIssue('ERROR', 'SCENE_SCRIPTS_IN_PROPS', file, 0, `${nodePath} 将 scripts 写进了 props。`, '将 "scripts": [...] 移到节点根层与 "type" 同级。');
    }

    if (!node.name && (!node.id || typeof node.id !== 'string')) {
      addIssue('ERROR', 'SCENE_ID_REQUIRED', file, 0, `${nodePath} 缺少唯一 id。`, '补充字符串字段 "id": "node-name"。');
    } else if (node.id) {
      if (ctx.ids.has(node.id)) {
        addIssue('ERROR', 'SCENE_ID_DUPLICATE', file, 0, `重复节点 id "${node.id}"。`, '保证同一场景/模板内节点 id 唯一。');
      }
      ctx.ids.add(node.id);
    }

    if (node.ref) {
      if (ctx.refs.has(node.ref)) {
        addIssue('ERROR', 'SCENE_REF_DUPLICATE', file, 0, `重复 ref "${node.ref}"。`, '同一作用域内每个 ref 必须唯一。');
      }
      ctx.refs.add(node.ref);
    }

    if (typeof node.type !== 'string' || !node.type) {
      addIssue('ERROR', 'SCENE_TYPE_REQUIRED', file, 0, `${nodePath} 缺少 type。`, '补充合法节点类型如 "Container"/"Sprite"。');
    } else if (LEGACY_NODES.has(node.type)) {
      addIssue('WARN', 'SCENE_LEGACY_NODE', file, 0, `${nodePath} 使用了旧节点 "${node.type}"。`, '新序列帧动画请改用 "PosterAnimation"。');
    } else if (!PREFERRED_NODES.has(node.type) && !ctx.templates.has(node.type)) {
      addIssue('ERROR', 'SCENE_UNKNOWN_NODE', file, 0, `${nodePath} 使用了未知节点类型 "${node.type}"。`, '检查拼写或在 templates/fragments 中声明同名模板（首字母大写）。');
    }

    if (['Sprite', 'PosterAnimation'].includes(node.type)) {
      if (props && ('fitHeight' in props || 'fitBox' in props)) {
        addIssue(
          'ERROR',
          'SCENE_FIT_INVALID',
          file,
          0,
          `${nodePath}.props 不能直接写 fitHeight/fitBox（会覆盖节点同名方法）。`,
          '在场景 JSON 中改用 "fit": { "height": 196 } 或 "fit": { "width": 96, "height": 96 }。',
        );
      }
      if (props?.fit != null) {
        const isPlainObj = typeof props.fit === 'object' && !Array.isArray(props.fit);
        const fitKeys = isPlainObj ? Object.keys(props.fit) : [];
        const hasOnlyValidKeys = fitKeys.every((k) => k === 'width' || k === 'height');
        const axes = isPlainObj ? [props.fit.width, props.fit.height].filter((v) => v !== undefined) : [];
        if (
          !isPlainObj ||
          !hasOnlyValidKeys ||
          !axes.length ||
          !axes.every(isPositiveNumber) ||
          props.width !== undefined ||
          props.height !== undefined
        ) {
          addIssue('ERROR', 'SCENE_FIT_INVALID', file, 0, `${nodePath} 的 fit 须为仅含正数 width/height 的对象，且不能混用固定尺寸。`, '例如 "fit": { "height": 196 }，移除同级 width/height。');
        }
      } else if (!isPositiveNumber(props?.width) || !isPositiveNumber(props?.height)) {
        addIssue('ERROR', 'SCENE_SIZE_REQUIRED', file, 0, `${nodePath} (${node.type}) 缺少显示尺寸。`, '在 props 中设置正数 width 和 height，或使用 fit 等比适配。');
      }
    }

    checkAnimationNode(file, node, props, nodePath);

    if (node.type === 'Graphics' && props?.shape) {
      const shape = props.shape;
      if (!VALID_SHAPES.has(shape.type)) {
        addIssue('ERROR', 'GRAPHICS_SHAPE_INVALID', file, 0, `${nodePath} Graphics shape.type "${shape.type}" 不支持。`, '仅支持 circle/ellipse/rect/roundRect/line/polygon。');
      } else if (
        ['circle', 'ellipse', 'rect', 'roundRect'].includes(shape.type) &&
        ((shape.x ?? 0) !== 0 || (shape.y ?? 0) !== 0)
      ) {
        addIssue('ERROR', 'GRAPHICS_SHAPE_ORIGIN', file, 0, `${nodePath} ${shape.type} 在 shape 内写了非零 x/y。`, '将偏移写到节点 props.x / props.y，shape 内保持 x=0, y=0。');
      }
    }

    if (node.type === 'Text' && typeof props?.text === 'string') {
      if (EMOJI_RE.test(props.text)) {
        addIssue('WARN', 'CANVAS_RAW_EMOJI', file, 0, `${nodePath} Canvas Text 包含原生 Emoji ("${props.text.slice(0, 20)}")。`, '改用风格化矢量图形、主题图标资产或简洁中文/数字标签，避免廉价拼贴感。');
      }
      for (const m of props.text.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)) {
        if (!cfg.dataKeys.has(m[1])) {
          addIssue('ERROR', 'TEXT_BINDING_NOT_FOUND', file, 0, `${nodePath} Text 绑定 "{${m[1]}}" 在 config.data 中未声明。`, `在 src/config.ts 的 data 中声明初始字段 ${m[1]}。`);
        }
      }
    }

    if (Array.isArray(node.scripts)) {
      for (const s of node.scripts) {
        if (!s || typeof s.id !== 'string' || typeof s.script !== 'string') {
          addIssue('ERROR', 'SCRIPT_ENTRY_INVALID', file, 0, `${nodePath}.scripts 条目须含 id 与 script。`, '{ "id": "hero-ctrl", "script": "scripts/HeroScript.ts" }');
          continue;
        }
        if (BUILTIN_SCRIPTS.has(s.script)) {
          if (s.script === 'RigidBody') hasRigidBody = true;
          continue;
        }
        const scriptTarget = path.resolve(SRC_DIR, s.script);
        if (!fs.existsSync(scriptTarget)) {
          addIssue('ERROR', 'SCRIPT_FILE_MISSING', file, 0, `${nodePath} 引用的脚本 "${s.script}" 不存在。`, `创建 src/${s.script} 并导出对应 Script 子类。`);
        } else {
          rawScriptMounts.push({
            scriptFile: scriptTarget,
            file,
            nodePath,
            localRefs: collectSubtreeRefs(node, ctx.templatesByName),
            sceneFile: ctx.sceneFile,
            fragmentFile: ctx.fragmentFile,
          });
        }
        if (!cfg.scripts.has(s.script)) {
          addIssue('ERROR', 'SCRIPT_NOT_REGISTERED', file, 0, `脚本 "${s.script}" 未在 src/config.ts 的 scripts 映射中注册。`, `在 config.scripts 中添加 '${s.script}': YourScriptClass。`);
        }
      }
    }

    if (props) collectAssetUris(props, file);

    if (Array.isArray(node.children)) {
      node.children.forEach((child, i) => checkNode(file, child, ctx, `${nodePath}.children[${i}]`));
    }
  };

  for (const [file, doc] of documents) {
    const templates = new Set();
    const templatesByName = new Map();
    const isScene = doc.type === 'Scene';

    // 若场景引用了 fragments，先校验存在性与注册状态，并合并其模板名
    if (isScene && Array.isArray(doc.fragments)) {
      for (const fragPath of doc.fragments) {
        if (typeof fragPath !== 'string') {
          addIssue('ERROR', 'FRAGMENT_PATH_INVALID', file, 0, 'Scene.fragments 条目必须是字符串路径。', '如 "fragments/enemy.json"。');
          continue;
        }
        const fragFile = path.resolve(SCENES_DIR, fragPath);
        const fragDoc = documents.get(fragFile);
        if (!fragDoc) {
          addIssue('ERROR', 'FRAGMENT_NOT_FOUND', file, 0, `引用的碎片 "${fragPath}" 不存在。`, `创建 src/scenes/${fragPath} 并声明 templates 数组。`);
        } else {
          if (!fragmentConsumers.has(fragFile)) fragmentConsumers.set(fragFile, new Set());
          fragmentConsumers.get(fragFile).add(file);
          if (Array.isArray(fragDoc.templates)) {
            for (const tpl of fragDoc.templates) {
              if (typeof tpl?.name === 'string') {
                templates.add(tpl.name);
                templatesByName.set(tpl.name, tpl);
              }
            }
          }
        }
        if (!cfg.fragments.has(fragPath)) {
          addIssue('ERROR', 'FRAGMENT_NOT_REGISTERED', file, 0, `碎片 "${fragPath}" 未在 src/config.ts 的 fragments 映射中注册。`, `在 config.fragments 中添加 '${fragPath}': fragJson。`);
        }
      }
    }

    if (Array.isArray(doc.templates)) {
      for (const tpl of doc.templates) {
        if (typeof tpl?.name !== 'string' || !/^[A-Z]/.test(tpl.name)) {
          addIssue('ERROR', 'TEMPLATE_NAME_INVALID', file, 0, `模板名 "${tpl?.name}" 须首字母大写。`, '将模板 name 改为 PascalCase，如 "Enemy"。');
        } else {
          templates.add(tpl.name);
          templatesByName.set(tpl.name, tpl);
        }
      }
      for (const tpl of doc.templates) {
        checkNode(
          file,
          tpl,
          {
            ids: new Set(),
            refs: new Set(),
            templates,
            templatesByName,
            sceneFile: isScene ? file : null,
            fragmentFile: isScene ? null : file,
          },
          `template:${tpl?.name || '?'}`,
        );
      }
    }

    if (isScene) {
      const label = doc.props?.label;
      if (!label) {
        addIssue('ERROR', 'SCENE_LABEL_REQUIRED', file, 0, 'Scene 缺少 props.label。', '在 Scene.props 中设置与 config.scenes 键一致的 label。');
      } else if (!cfg.scenes.has(label)) {
        addIssue('ERROR', 'SCENE_NOT_REGISTERED', file, 0, `Scene "${label}" 未在 config.scenes 注册。`, `在 src/config.ts 的 scenes 中注册 ${label}: { id: '${label}', scene: ... }。`);
      }
      if (!isPositiveNumber(doc.props?.width) || !isPositiveNumber(doc.props?.height)) {
        addIssue('ERROR', 'SCENE_SIZE_REQUIRED', file, 0, 'Scene 根 props.width / props.height 必须为正数。', '与 config.app.width/height 保持一致，如横屏 width: 1920, height: 1088（竖屏 1088×1920）。');
      } else if (
        label &&
        cfg.initialScenes.has(label) &&
        cfg.appWidth !== null &&
        cfg.appHeight !== null &&
        (doc.props.width !== cfg.appWidth || doc.props.height !== cfg.appHeight)
      ) {
        addIssue(
          'ERROR',
          'SCENE_VIEWPORT_MISMATCH',
          file,
          0,
          `首屏场景 "${label}" 根尺寸 (${doc.props.width}x${doc.props.height}) 与 config.app (${cfg.appWidth}x${cfg.appHeight}) 不一致。`,
          `将 ${rel(file)} 根 props.width/height 同步为 ${cfg.appWidth}x${cfg.appHeight}。`,
        );
      }
      const rootCtx = {
        ids: new Set(),
        refs: new Set(),
        templates,
        templatesByName,
        sceneFile: file,
        fragmentFile: null,
      };
      checkNode(file, doc, rootCtx, 'root');
      collectSceneScripts(doc, templatesByName);
      sceneStaticRefsByFile.set(file, collectSubtreeRefs(doc, templatesByName));
    } else if (!Array.isArray(doc.templates)) {
      addIssue('ERROR', 'SCENE_DOCUMENT_INVALID', file, 0, '场景 JSON 须为 Scene 或包含 templates 数组的碎片。', '补充 "type": "Scene" 或 "templates": [...] 。');
    }
  }

  if (hasRigidBody && !cfg.physicsEnabled) {
    addIssue('ERROR', 'PHYSICS_DISABLED', path.join(SRC_DIR, 'config.ts'), 0, '场景挂载了 RigidBody，但 config.app.physics.enabled 未设为 true。', '在 src/config.ts 的 app.physics 中设置 enabled: true。');
  }

  // 解析每个脚本挂载点在运行时 resolveScriptRefs 可见的 ref 集合（局部子树 ref ∪ 所属 Scene 静态 ref）
  const scriptMounts = new Map();
  for (const mount of rawScriptMounts) {
    const sceneRefs = new Set();
    if (mount.sceneFile) {
      for (const r of sceneStaticRefsByFile.get(mount.sceneFile) || []) sceneRefs.add(r);
    } else if (mount.fragmentFile) {
      const consumers = fragmentConsumers.get(mount.fragmentFile);
      const targetScenes = consumers && consumers.size > 0 ? consumers : sceneStaticRefsByFile.keys();
      for (const sf of targetScenes) {
        for (const r of sceneStaticRefsByFile.get(sf) || []) sceneRefs.add(r);
      }
    }
    const availableRefs = new Set([...mount.localRefs, ...sceneRefs]);
    if (!scriptMounts.has(mount.scriptFile)) scriptMounts.set(mount.scriptFile, []);
    scriptMounts.get(mount.scriptFile).push({
      file: mount.file,
      nodePath: mount.nodePath,
      localRefs: mount.localRefs,
      availableRefs,
    });
  }
  return { scriptMounts, mountedScriptKeys };
}

// 4. 校验 src/**/*.ts 品质与引擎硬红线
function stripCommentsPreserveOffsets(source, maskStrings = false) {
  return source.replace(
    /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (m) => (maskStrings || m[0] === '/' ? m.replace(/[^\n]/g, ' ') : m),
  );
}

function extractBraceBody(clean, bodyStart) {
  let depth = 1;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let i = bodyStart;
  while (i < clean.length && depth > 0) {
    const ch = clean[i];
    if (inSingle) {
      if (ch === '\\') i++;
      else if (ch === "'") inSingle = false;
    } else if (inDouble) {
      if (ch === '\\') i++;
      else if (ch === '"') inDouble = false;
    } else if (inTemplate) {
      if (ch === '\\') i++;
      else if (ch === '`') inTemplate = false;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '`') {
      inTemplate = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
    }
    i++;
  }
  return { body: clean.slice(bodyStart, Math.max(bodyStart, i - 1)), end: i };
}

function checkKeyHookPreventDefault(file, content, clean) {
  const hookRe = /\bonKey(?:Down|Up)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{/g;
  for (const match of clean.matchAll(hookRe)) {
    const bodyStart = match.index + match[0].length;
    const { body } = extractBraceBody(clean, bodyStart);
    const callMatch = /\bpreventDefault\s*\(/.exec(body);
    if (callMatch) {
      const lineNo = content.slice(0, bodyStart + callMatch.index).split('\n').length;
      addIssue(
        'ERROR',
        'KEY_HOOK_PREVENT_DEFAULT',
        file,
        lineNo,
        '禁止在 onKeyDown/onKeyUp 中调用 preventDefault()（@seastar/liko 以 passive: true 监听全局键盘，真机按键会报被动监听错）。',
        '移除 e.preventDefault()；页面滚动已由画布容器样式禁止。',
      );
    }
  }
}

function scanClassBodies(clean, classRe, onTopLevel) {
  for (const match of clean.matchAll(classRe)) {
    let depth = 1;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let i = match.index + match[0].length;
    while (i < clean.length && depth > 0) {
      const ch = clean[i];
      if (inSingle) {
        if (ch === '\\') i++;
        else if (ch === "'") inSingle = false;
      } else if (inDouble) {
        if (ch === '\\') i++;
        else if (ch === '"') inDouble = false;
      } else if (inTemplate) {
        if (ch === '\\') i++;
        else if (ch === '`') inTemplate = false;
      } else if (ch === "'") {
        inSingle = true;
      } else if (ch === '"') {
        inDouble = true;
      } else if (ch === '`') {
        inTemplate = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
      } else if (depth === 1) {
        const res = onTopLevel(i);
        if (res) {
          i += res.advance;
          depth += res.depthDelta || 0;
        }
      }
      i++;
    }
  }
}

function checkScriptLifecycleRules(file, content, clean) {
  scanClassBodies(clean, /\bclass\s+[A-Za-z_$][\w$]*\s+extends\s+(?:Script|BaseScript)\b[^{]*\{/g, (i) => {
    const prev = i > 0 ? clean[i - 1] : '\n';
    if (!/[\s;{}]/.test(prev)) return null;
    const updMatch = /^(?:(?:public|protected|private|override|async)\s+)*update\s*\([^)]*\)\s*(?::\s*[^{]+)?\{/.exec(
      clean.slice(i),
    );
    if (!updMatch) return null;
    const lineNo = content.slice(0, i).split('\n').length;
    addIssue(
      'ERROR',
      'SCRIPT_UPDATE_OVERRIDE',
      file,
      lineNo,
      'Script 子类禁止定义 update(...) 方法（会覆盖引擎生命周期调度，导致 onAwake/onStart/onUpdate 失效）。',
      '改写为 onUpdate(delta: number)，或给自定义方法另起名称。',
    );
    return { advance: updMatch[0].length - 1, depthDelta: 1 };
  });

  scanClassBodies(clean, /\bclass\s+[A-Za-z_$][\w$]*\s+extends\s+UiScript\b[^{]*\{/g, (i) => {
    const prev = i > 0 ? clean[i - 1] : '\n';
    if (!/[\s;{}]/.test(prev)) return null;
    const updMatch = /^(?:(?:public|protected|private|override|async)\s+)*onUpdate\s*\([^)]*\)\s*(?::\s*[^{]+)?\{/.exec(
      clean.slice(i),
    );
    if (!updMatch) return null;
    const lineNo = content.slice(0, i).split('\n').length;
    addIssue(
      'ERROR',
      'UI_SCRIPT_ONUPDATE_UNSUPPORTED',
      file,
      lineNo,
      'UiScript 不支持 onUpdate(delta) 生命周期，引擎永远不会调用该方法（会导致倒计时或动效状态静默失效）。',
      '移除 UiScript.onUpdate；逐帧状态改由 Canvas Script.onUpdate 通过 config.data 或 broadcast 驱动，短时视觉过渡用 CSS transition/animation。',
    );
    return { advance: updMatch[0].length - 1, depthDelta: 1 };
  });

  const onUpdateRe = /\bonUpdate\s*\([^)]*\)\s*(?::\s*[^{]+)?\{/g;
  for (const match of clean.matchAll(onUpdateRe)) {
    const bodyStart = match.index + match[0].length;
    const { body } = extractBraceBody(clean, bodyStart);
    const hiddenMatch = /\bdocument\.hidden\b|\bdocument\.visibilityState\s*===?\s*['"]hidden['"]/.exec(body);
    if (hiddenMatch) {
      const lineNo = content.slice(0, bodyStart + hiddenMatch.index).split('\n').length;
      addIssue(
        'ERROR',
        'SCRIPT_DOCUMENT_HIDDEN_GUARD',
        file,
        lineNo,
        '禁止在 onUpdate 中检查 document.hidden / visibilityState 拦截推进（会冻结无头试玩）。',
        '移除 onUpdate 中的 document.hidden 守卫；仅在 visibilitychange 中清理瞬时按键或按需切业务暂停。',
      );
    }
  }
}

function checkScriptUseRefs(file, content, clean, mounts) {
  if (!mounts || mounts.length === 0) return;
  const useRefs = [];
  scanClassBodies(clean, /\bclass\s+[A-Za-z_$][\w$]*\s+extends\s+[A-Za-z_$][\w$.]*[^{]*\{/g, (i) => {
    const prev = i > 0 ? clean[i - 1] : '\n';
    if (!/[\s;{}]/.test(prev) || /\bstatic\s+$/.test(clean.slice(Math.max(0, i - 16), i))) return null;
    const refMatch =
      /^(?:(?:public|protected|private|readonly|override|declare)\s+)*([A-Za-z_$][\w$]*)\s*[!?]?\s*(?::[^=;{\n]+)?=\s*(?:Script|BaseScript)\.useRef\s*(?:<|\()/.exec(
        clean.slice(i),
      );
    if (!refMatch) return null;
    useRefs.push({ name: refMatch[1], lineNo: content.slice(0, i).split('\n').length });
    return { advance: refMatch[0].length - 1 };
  });

  for (const { name, lineNo } of useRefs) {
    for (const mount of mounts) {
      if (mount.availableRefs.has(name)) continue;
      const ordered = [...mount.localRefs, ...[...mount.availableRefs].filter((r) => !mount.localRefs.has(r))];
      const availableHint = ordered.length > 0 ? ordered.slice(0, 12).join(', ') : '';
      addIssue(
        'ERROR',
        'SCRIPT_REF_NOT_FOUND',
        file,
        lineNo,
        `Script.useRef 字段 "${name}" 在 ${rel(mount.file)} (${mount.nodePath}) 及所属场景中未找到同名节点 ref，运行时会抛 [useRef] not found。`,
        availableHint
          ? `将字段名改为已有 ref（当前可用：${availableHint}），或在对应节点 JSON 根层补充 "ref": "${name}"。`
          : `在对应节点 JSON 根层补充 "ref": "${name}"（与 type、props 同级）。`,
      );
    }
  }
}

function checkCloneNodeOptions(file, content, clean) {
  const cloneRe = /\.cloneNode\s*(?:<[^;()]*>)?\s*\(\s*\{/g;
  for (const match of clean.matchAll(cloneRe)) {
    const bodyStart = match.index + match[0].length;
    const { body } = extractBraceBody(clean, bodyStart);
    const keys = new Set();
    for (const entry of splitTopLevelEntries(body)) {
      if (entry.startsWith('...') || entry.startsWith('[')) continue;
      const colon = entry.indexOf(':');
      const head = (colon === -1 ? entry : entry.slice(0, colon)).trim();
      const keyMatch = head.match(/^['"]([^'"]+)['"]$|^([A-Za-z_$][\w$]*)$/);
      if (keyMatch) keys.add(keyMatch[1] || keyMatch[2]);
    }
    if (keys.has('template') && keys.has('label')) {
      const lineNo = content.slice(0, match.index).split('\n').length;
      addIssue(
        'ERROR',
        'CLONE_NODE_LABEL_IGNORED',
        file,
        lineNo,
        'cloneNode 同时传入 template 与 label 时，label 会被引擎静默忽略（label 仅用于未传 template 时按标签查找克隆源）。',
        '给克隆体命名改用 newLabel（实例数据传 userData），如 cloneNode({ template: "Foo", newLabel: "bar", userData: { ... } })。',
      );
    }
  }
}

function checkTypeScriptFiles(referencedAssets, scriptMounts, lazyIds) {
  const tsFiles = walkFiles(SRC_DIR, '.ts').filter((f) => !f.endsWith('.d.ts'));
  const mountCall = /\.\s*(?:createNode|cloneNode|setScripts|addScript|fromJson)\s*(?:\?\.\s*)?(?:<[^;()]*>\s*)?\(/;
  let hasDynamicMount = false;
  for (const file of tsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const clean = stripCommentsPreserveOffsets(content);
    // 排除日志等字符串中的调用示例。真实调用也只提示试玩确认，不能证明脚本已经挂载。
    hasDynamicMount ||= mountCall.test(clean) && mountCall.test(stripCommentsPreserveOffsets(content, true));
    const hasAsyncAssetsLoad = /\bAssets\.load\s*(?:<[^>\n]+>)?\s*\(/.test(clean);
    checkKeyHookPreventDefault(file, content, clean);
    checkScriptLifecycleRules(file, content, clean);
    checkScriptUseRefs(file, content, clean, scriptMounts.get(path.resolve(file)));
    checkCloneNodeOptions(file, content, clean);
    const usesManifest = clean.includes('game-asset-manifest/virtual');
    const rawLines = content.split('\n');
    const codeLines = clean.split('\n');

    codeLines.forEach((line, idx) => {
      const lineNo = idx + 1;
      if (usesManifest && /\bdescriptors\s*\[\s*(['"`])(?:assets|annotations|rhythms):\/\/[^'"`\n]*\1\s*\]/.test(line)) {
        addIssue('WARN', 'ASSET_DESCRIPTOR_URI_KEY', file, lineNo, '清单 descriptors 使用裸 assetId 作键。', '直接传入资产 ID，不带 URI 前缀。');
      }
      if (/\.(beginFill|endFill|lineStyle|drawCircle|drawRect|drawRoundedRect)\s*\(/.test(line)) {
        addIssue('ERROR', 'PIXI_V7_API', file, lineNo, '检测到 PixiJS v7 已废弃的 Graphics API。', '改用 PixiJS v8 写法：g.circle(x, y, r).fill(color) / g.stroke({ color, width })。');
      }
      if (/\bwindow\.Liko\b|\bglobalThis\.Liko\b/.test(line)) {
        addIssue('ERROR', 'DEBUG_API_IN_GAME', file, lineNo, '业务源码禁止直接引用调试对象 window.Liko。', '改用 Script / UiScript 原生属性（this.stage / this.scene / config.data）。');
      }
      const hasDynamicUri =
        /`[^`]*(?:assets|annotations|rhythms):\/\/[^`]*\$\{/.test(line) ||
        /['"](?:assets|annotations|rhythms):\/\/[^'"]*['"]\s*\+/.test(line);
      if (hasDynamicUri) {
        addIssue('ERROR', 'ASSET_DYNAMIC_URI', file, lineNo, '禁止动态拼接 assets:///annotations:///rhythms:// URI（构建插件无法静态扫描）。', '改用完整静态字面量或只读映射表，如 const ICONS = { a: "assets://a" } as const。');
      }
      if (
        /\.src\s*=\s*['"`]assets:\/\//.test(line) ||
        /\.setAttribute\s*\(\s*['"]src['"]\s*,\s*['"`]assets:\/\//.test(line) ||
        /\.style\.backgroundImage\s*=\s*['"`][^'"`]*url\(\s*['"]?assets:\/\//.test(line) ||
        /\.style\.setProperty\s*\(\s*['"]background-image['"]\s*,\s*['"`][^'"`]*url\(\s*['"]?assets:\/\//.test(line)
      ) {
        addIssue(
          'ERROR',
          'UI_DYNAMIC_ASSET_URI',
          file,
          lineNo,
          'TS 脚本直接给 DOM 赋 assets:// URI 不会被静态解析并会导致 failedRequests。',
          '改用 UiScript 的 this.setImage(target, "assets://id")、this.setStyle(target, { backgroundImage: "url(assets://id)" }) 或 this.resolveAssetUrl("assets://id")。',
        );
      }
      if (/\bsound\.preset\s*\[/.test(line)) {
        addIssue('ERROR', 'SOUND_PRESET_DYNAMIC', file, lineNo, '禁止动态索引 sound.preset[name]。', '改用静态属性调用，如 sound.preset.hit(0.7)。');
      }
      if (/\bAssets\.get\s*(?:<[^>\n]+>)?\s*\(\s*['"`]assets:\/\/[^'"`\n]+['"`]\s*\)\s*\??\.\s*meta\b/.test(line)) {
        addIssue(
          'ERROR',
          'ASSET_GET_META_INVALID',
          file,
          lineNo,
          'Assets.get("assets://...") 返回运行时资源（如 Texture），没有顶层 .meta 属性，运行时恒为 undefined 并会导致尺寸回退变形。',
          '静图自然宽高读 Assets.get<Texture>("assets://id")?.orig；PosterAnimation 直接用 anim.url / anim.bind(...)；仅需手读其他元数据（如 lazy 尺寸或朝向）时从 "@seastar/game-asset-manifest/virtual" 导入 descriptors 并用裸 assetId 索引。',
        );
      }
      if (/\bstage\??\.data\.set\s*\(\s*\{/.test(line)) {
        addIssue(
          'ERROR',
          'STAGE_DATA_SET_OBJECT',
          file,
          lineNo,
          'stage.data.set(key, value) 仅接受单键两参，不支持传入对象 patch（会导致 UI 无法收到 onDataChange 通知）。',
          '写入优先直接逐字段赋值 config.data.x = v，或传两参 this.stage?.data.set("x", v)。',
        );
      }
      if (lazyIds.size > 0 && !hasAsyncAssetsLoad) {
        for (const m of line.matchAll(/\bAssets\.get\s*(?:<[^>\n]+>)?\s*\(\s*['"`](?:assets|annotations|rhythms):\/\/([a-z][a-z0-9-]*)(?:\/[a-z][a-z0-9-]*)?['"`]\s*\)/g)) {
          const id = m[1];
          if (lazyIds.has(id)) {
            addIssue(
              'WARN',
              'ASSET_LAZY_SYNC_GET',
              file,
              lineNo,
              `资产 "${id}" 已列入 assets/lazy.json（启动不预载），未先 await Assets.load() 就直接同步 Assets.get() 首帧会返回 undefined。`,
              `若 "${id}" 为动画生产源图，待机应改用对应的 PosterAnimation 海报（assets://<motion-id>）；若确需运行时消费，请先 await Assets.load(...) 再读取。`,
            );
          }
        }
      }
      if (!hasDynamicUri) {
        recordAssetUrisFromString(line, file, lineNo, referencedAssets);
      }
      if (/\@ts-(?:ignore|expect-error)\b/.test(rawLines[idx])) {
        addIssue('ERROR', 'TS_SUPPRESSION_FORBIDDEN', file, lineNo, '禁止使用 @ts-ignore 或 @ts-expect-error 掩盖类型错误。', '修正类型标注或使用类型收窄。');
      }
    });
  }
  return hasDynamicMount;
}

// 5. 校验 src/ui/**/*.{html,css} 规范
function stripMarkupAndCssComments(source, isHtml) {
  let out = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  if (isHtml) {
    out = out.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  }
  return out;
}

function checkHtmlAndCssUi(referencedAssets) {
  const uiFiles = [...walkFiles(UI_DIR, '.html'), ...walkFiles(UI_DIR, '.css')];
  const definedCssVars = new Set();
  const parsedUiFiles = [];

  const indexHtmlPath = path.join(ROOT, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    const indexContent = stripMarkupAndCssComments(fs.readFileSync(indexHtmlPath, 'utf8'), true);
    for (const m of indexContent.matchAll(/(?:^|[{;\s"'])(--[A-Za-z0-9_-]+)\s*:/gm)) {
      definedCssVars.add(m[1]);
    }
  }

  for (const tsFile of walkFiles(SRC_DIR, '.ts')) {
    const tsContent = stripCommentsPreserveOffsets(fs.readFileSync(tsFile, 'utf8'));
    for (const m of tsContent.matchAll(/\bsetProperty\s*\(\s*['"](--[A-Za-z0-9_-]+)['"]/g)) {
      definedCssVars.add(m[1]);
    }
    for (const m of tsContent.matchAll(/['"](--[A-Za-z0-9_-]+)['"]\s*:/g)) {
      definedCssVars.add(m[1]);
    }
  }

  const lintFiles = new Set(uiFiles);
  for (const file of new Set([...uiFiles, ...walkFiles(SRC_DIR, '.css')])) {
    const isHtml = file.endsWith('.html');
    const content = stripMarkupAndCssComments(fs.readFileSync(file, 'utf8'), isHtml);
    if (lintFiles.has(file)) parsedUiFiles.push({ file, isHtml, content });
    for (const m of content.matchAll(/(?:^|[{;\s"'])(--[A-Za-z0-9_-]+)\s*:/gm)) {
      definedCssVars.add(m[1]);
    }
  }

  for (const { file, isHtml, content } of parsedUiFiles) {
    const lines = content.split('\n');
    const reportedVars = new Set();
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      if (isHtml && /<script\b/i.test(line)) {
        addIssue('ERROR', 'UI_SCRIPT_TAG', file, lineNo, 'HTML UI 模板禁止包含 <script> 标签。', '将交互逻辑写入对应的 UiScript 类（src/ui/*.ts）。');
      }
      if (/\bposition\s*:\s*fixed\b/.test(line)) {
        addIssue('ERROR', 'UI_FIXED_POSITION', file, lineNo, 'HTML UI 禁止使用 position: fixed（会破坏逻辑画布缩放）。', '改用 position: absolute 配合逻辑像素或百分比。');
      }
      if (/\b\d+(?:\.\d+)?v[wh]\b/.test(line)) {
        addIssue('ERROR', 'UI_VIEWPORT_UNITS', file, lineNo, 'HTML UI 禁止使用 vw/vh 视口单位。', '改用相对容器的百分比（%）或逻辑像素（px）。');
      }
      if (/\b(?:oklch|color-mix)\s*\(|@layer\b/.test(line)) {
        addIssue('ERROR', 'UI_CSS_COMPAT', file, lineNo, '检测到低版本 WebView 不兼容的 CSS 特性（oklch/color-mix/@layer）。', '改用 rgba()/hsla() 与常规选择器。');
      }
      if (/(?:^|[;{\s])(?:row-|column-)?gap\s*:/.test(line)) {
        addIssue('WARN', 'UI_FLEX_GAP_COMPAT', file, lineNo, '低版本 WebView 可能不兼容 Flex/Grid gap。', '改用子元素 margin 控制间距以保证兼容性。');
      }
      for (const m of line.matchAll(/\bvar\(\s*(--[A-Za-z0-9_-]+)\s*([,)])/g)) {
        const varName = m[1];
        const hasFallback = m[2] === ',';
        if (!hasFallback && !definedCssVars.has(varName) && !reportedVars.has(varName)) {
          reportedVars.add(varName);
          addIssue(
            'WARN',
            'UI_CSS_VAR_UNDEFINED',
            file,
            lineNo,
            `静态扫描未找到 CSS 变量 "${varName}" 的定义。`,
            `若宿主或脚本未在运行时设置 ${varName}，请补充定义或提供回退值。`,
          );
        }
      }
      recordAssetUrisFromString(line, file, lineNo, referencedAssets);
    });
  }
}

// 6. 交叉校验资产引用、附属文件与来源纯文本规范
function checkAssetReferences(assetIndex, referenced) {
  const { descriptors, annotations, rhythms, lazyIds } = assetIndex;
  const referencedIds = new Set();
  for (const { assetId, actionId, file, line } of referenced.assets.values()) {
    referencedIds.add(assetId);
    const desc = descriptors.get(assetId);
    if (!desc) {
      addIssue(
        'ERROR',
        'ASSET_DESCRIPTOR_MISSING',
        file,
        line,
        `引用了未登记的资产 "assets://${assetId}"（缺少合规的 assets/${assetId}.json）。`,
        `通过 liko-assets 生成并落地合规 descriptor assets/${assetId}.json，或移除未使用的引用。`,
      );
      continue;
    }
    if (actionId) {
      const actions = Array.isArray(desc.meta?.actions) ? desc.meta.actions : [];
      if (!actions.some((a) => a && typeof a === 'object' && a.id === actionId)) {
        addIssue(
          'ERROR',
          'ASSET_ACTION_NOT_FOUND',
          file,
          line,
          `资产 "assets://${assetId}" 的 meta.actions 中不存在动作 "${actionId}"。`,
          `核对 assets/${assetId}.json 的 meta.actions 列表或修正动作名。`,
        );
      }
    }
  }

  for (const [key, { assetId, name, file, line }] of referenced.annotations.entries()) {
    if (!annotations.has(key)) {
      addIssue(
        'ERROR',
        'ASSET_ANNOTATION_MISSING',
        file,
        line,
        `引用了缺失的语义标注 "annotations://${key}"（缺少 assets/${assetId}/${name}.annotation.json）。`,
        `通过 liko-assets（<hub-cli> annotate）补齐标注，或修正引用名。`,
      );
    }
  }

  for (const [key, { assetId, name, file, line }] of referenced.rhythms.entries()) {
    if (!rhythms.has(key)) {
      addIssue(
        'ERROR',
        'ASSET_RHYTHM_MISSING',
        file,
        line,
        `引用了缺失的音游谱面 "rhythms://${key}"（缺少 assets/${assetId}/${name}.rhythm.json）。`,
        `通过 liko-assets 补齐谱面文件，或修正引用名。`,
      );
    }
  }

  for (const { assetId, file, doc } of annotations.values()) {
    const desc = descriptors.get(assetId);
    if (!desc) {
      addIssue(
        'ERROR',
        'ASSET_COMPANION_ORPHAN',
        file,
        0,
        `附属文件 "${rel(file)}" 对应的主资产 "assets/${assetId}.json" 不存在（会导致清单构建失败）。`,
        `删除废弃的 assets/${assetId}/ 目录，或补回对应的 assets/${assetId}.json。`,
      );
      continue;
    }
    if (desc.type !== 'image') {
      addIssue(
        'ERROR',
        'ASSET_ANNOTATION_OWNER_INVALID',
        file,
        0,
        `语义标注 "${rel(file)}" 仅支持挂在 image 资产下，当前 "assets/${assetId}.json" 类型为 "${desc.type}"。`,
        `移除无效标注或确保主资产为 image descriptor。`,
      );
    } else if (
      doc?.space &&
      desc.meta &&
      isPositiveNumber(desc.meta.width) &&
      isPositiveNumber(desc.meta.height) &&
      (doc.space.width !== desc.meta.width || doc.space.height !== desc.meta.height)
    ) {
      addIssue(
        'ERROR',
        'ASSET_ANNOTATION_SPACE_MISMATCH',
        file,
        0,
        `语义标注 "${rel(file)}" 空间尺寸 (${doc.space.width}x${doc.space.height}) 与主图 descriptor (${desc.meta.width}x${desc.meta.height}) 不一致。`,
        `用 liko-assets 基于当前主图重新生成标注，避免构建失败或坐标偏移。`,
      );
    }
  }

  // 多朝向资产自带 actor-root 标注时，校验源码是否按统一 sharedScale + actor-root 契约消费
  const referencedActorRoots = [];
  for (const [key, entry] of annotations.entries()) {
    if (entry.name !== 'actor-root' || !referencedIds.has(entry.assetId)) continue;
    const desc = descriptors.get(entry.assetId);
    const geom = entry.doc?.geometry;
    if (desc?.type === 'image' && geom?.kind === 'point-set' && Array.isArray(geom.points) && geom.points.length === 2) {
      referencedActorRoots.push({ key, assetId: entry.assetId });
    }
  }
  if (referencedActorRoots.length >= 2) {
    const unused = referencedActorRoots.filter(({ key }) => !referenced.annotations.has(key));
    if (unused.length > 0) {
      const firstRef = referenced.assets.get(unused[0].assetId);
      const idsText = unused.slice(0, 4).map((item) => item.assetId).join(', ');
      const suffix = unused.length > 4 ? ` 等 ${unused.length} 项` : '';
      addIssue(
        'ERROR',
        'MULTI_FACING_ACTOR_ROOT_UNUSED',
        firstRef ? firstRef.file : ASSETS_DIR,
        firstRef ? firstRef.line : 0,
        `多朝向资产（${idsText}${suffix}）已具备 actor-root 语义标注，但源码未引用对应的 annotations://<id>/actor-root（若按朝向分别调 fitHeight/fitBox 会导致不同方向大小跳变）。`,
        `按 liko-dev/references/liko-media-annotations.md 第 5 节为整组计算唯一 sharedScale，换向时按序设 sprite.texture → setSize(orig.width, orig.height) → anchor.set(ax/w, ay/h) → scale.set(sharedScale)。`,
      );
    }
  }

  for (const { assetId, file } of rhythms.values()) {
    const desc = descriptors.get(assetId);
    if (!desc) {
      addIssue(
        'ERROR',
        'ASSET_COMPANION_ORPHAN',
        file,
        0,
        `附属文件 "${rel(file)}" 对应的主资产 "assets/${assetId}.json" 不存在（会导致清单构建失败）。`,
        `删除废弃的 assets/${assetId}/ 目录，或补回对应的 assets/${assetId}.json。`,
      );
      continue;
    }
    if (desc.type !== 'music') {
      addIssue(
        'ERROR',
        'ASSET_RHYTHM_OWNER_INVALID',
        file,
        0,
        `音游谱面 "${rel(file)}" 仅支持挂在 music 资产下，当前 "assets/${assetId}.json" 类型为 "${desc.type}"。`,
        `移除无效谱面或确保主资产为 music descriptor。`,
      );
    }
  }

  for (const lazyId of lazyIds) {
    if (!descriptors.has(lazyId)) {
      addIssue(
        'WARN',
        'ASSET_LAZY_ID_MISSING',
        path.join(ASSETS_DIR, 'lazy.json'),
        0,
        `assets/lazy.json 列出了不存在的资产 ID "${lazyId}"。`,
        `从 assets/lazy.json 移除已废弃或拼写错误的 ID。`,
      );
    }
  }

  for (const { assetId } of referenced.annotations.values()) referencedIds.add(assetId);
  for (const { assetId } of referenced.rhythms.values()) referencedIds.add(assetId);

  for (const [assetId, desc] of descriptors.entries()) {
    if (referencedIds.has(assetId)) continue;
    const isLazy = lazyIds.has(assetId);
    if (/-candidate(?:-[a-z0-9-]+)?$/.test(assetId)) {
      addIssue(
        'WARN',
        'ASSET_CANDIDATE_LEFTOVER',
        path.join(ASSETS_DIR, `${assetId}.json`),
        0,
        isLazy
          ? `检测到未被源码引用的试画候选文件 "assets/${assetId}.json"（已标记 lazy，建议清理废弃候选）。`
          : `检测到未被源码引用的试画候选文件 "assets/${assetId}.json"，会进入首屏预加载清单。`,
        `若该候选图已废弃或已正式转正吸收，请删除 assets/${assetId}.json 避免残留。`,
      );
      continue;
    }
    if (!isLazy && desc.type !== 'sfx' && desc.type !== 'music') {
      addIssue(
        'WARN',
        'ASSET_UNREFERENCED_PRELOAD',
        path.join(ASSETS_DIR, `${assetId}.json`),
        0,
        `资产 "assets/${assetId}.json"（${desc.type}）未扫描到静态资源 URI 引用，且未列入 assets/lazy.json，会参与首屏预加载。`,
        `先核对 descriptors 等间接引用，确认废弃后再删除；仅需元数据或仅供生成动画的源图可加入 assets/lazy.json。`,
      );
    }
  }
}

// 7. 校验 docs/sources/ 纯文本规范
function checkSourcesDir() {
  if (!fs.existsSync(SOURCES_DIR)) return;
  for (const file of walkFiles(SOURCES_DIR)) {
    if (BINARY_SOURCE_EXT_RE.test(file)) {
      addIssue(
        'ERROR',
        'SOURCES_BINARY_FORBIDDEN',
        file,
        0,
        `docs/sources/ 下禁止存放二进制媒体文件 "${rel(file)}"。`,
        '删除本地二进制文件，改用纯 UTF-8 文本记录远端 CDN URL。',
      );
    }
  }
}

function main() {
  const jsonOutput = process.argv.includes('--format=json') || process.argv.includes('--json');
  const cfg = parseConfig();
  const assetIndex = loadAndValidateAssets();
  const referenced = {
    assets: new Map(),
    annotations: new Map(),
    rhythms: new Map(),
  };

  const { scriptMounts, mountedScriptKeys } = checkScenes(cfg, assetIndex.descriptors, referenced);
  const hasDynamicMount = checkTypeScriptFiles(referenced, scriptMounts, assetIndex.lazyIds);
  if (cfg.scripts.size > mountedScriptKeys.size) {
    const unmountedScripts = [...cfg.scripts].filter((key) => !mountedScriptKeys.has(key));
    const configFile = path.join(SRC_DIR, 'config.ts');
    const configContent = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : '';
    const line = findLine(configContent, /\bscripts\s*:/);
    if (hasDynamicMount) {
      addIssue(
        'WARN',
        'SCRIPT_MOUNT_UNVERIFIED',
        configFile,
        line,
        `场景静态节点未挂载 ${unmountedScripts.length} 个注册脚本（${unmountedScripts.slice(0, 4).join(', ')}），代码中存在可能的动态挂载。`,
        '试玩确认对应脚本实例和行为；已动态挂载的脚本无需在场景中重复添加。',
      );
    } else if (mountedScriptKeys.size === 0) {
      addIssue(
        'ERROR',
        'SCENE_NO_SCRIPT_MOUNT',
        configFile,
        line,
        `config.scripts 注册了 ${cfg.scripts.size} 个脚本，但未发现任何场景实例挂载或动态挂载调用。仅声明模板不会创建实例。`,
        `实例化带脚本的模板，或在对应 Scene JSON 节点根层添加 "scripts": [{ "id": "game-director", "script": "${unmountedScripts[0]}" }]。`,
      );
    } else {
      for (const key of unmountedScripts) {
        const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const line = configContent ? findLine(configContent, new RegExp(`['"]${escaped}['"]|\\b${escaped}\\b`)) : 0;
        addIssue(
          'WARN',
          'SCRIPT_REGISTERED_UNUSED',
          configFile,
          line,
          `脚本 "${key}" 已在 config.scripts 注册，但未在场景节点或模板实例中挂载。`,
          `确认是否漏在 Scene JSON 根层写 "scripts": [{ "id": "...", "script": "${key}" }]；若改用代码直接 new/addScript 则无需注册到 config.scripts。`,
        );
      }
    }
  }
  checkHtmlAndCssUi(referenced);
  checkAssetReferences(assetIndex, referenced);
  checkSourcesDir();

  if (jsonOutput) {
    process.stdout.write(
      `${JSON.stringify({
        status: errors.length > 0 ? 'FAIL' : 'PASS',
        errorCount: errors.length,
        warningCount: warnings.length,
        errors,
        warnings,
      })}\n`,
    );
    if (errors.length > 0) process.exit(1);
    return;
  }

  for (const w of warnings) {
    const loc = w.line ? `${w.file}:${w.line}` : w.file;
    console.warn(`[WARN][${w.code}] ${loc} | ${w.reason} | 建议: ${w.fix}`);
  }
  for (const e of errors) {
    const loc = e.line ? `${e.file}:${e.line}` : e.file;
    console.error(`[ERROR][${e.code}] ${loc} | ${e.reason} | 修复: ${e.fix}`);
  }

  if (errors.length > 0) {
    console.error(`\ncheck-game 失败：${errors.length} 个错误，${warnings.length} 个警告。`);
    process.exit(1);
  }
  console.log(`check-game 通过：0 个错误，${warnings.length} 个警告。`);
}

main();
