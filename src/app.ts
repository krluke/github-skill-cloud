import { Hono } from 'hono';
import type { CacheProvider } from './adapters/cache.js';
import { createMemoryCache } from './adapters/cache.js';
import type { FontProvider } from './adapters/font.js';
import {
  QueryError,
  parseQuery,
  searchParamsToObject,
  type ParsedQuery,
} from './config/query.js';
import { renderScheme, type CloudConfig, type CloudSkill } from './core.js';
import { aggregateRepos, type RawRepo } from './github/aggregator.js';
import {
  GitHubAuthError,
  GitHubError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  createGitHubClient,
  parseTokens,
  type GitHubClient,
} from './github/client.js';
import {
  DEVICON_ICON_BASE_URL,
  PREVIEW_SKILL_NAMES,
  createFetchDeviconAssetProvider,
  deviconClientData,
  getDeviconAssets,
  iconChoices,
  resolveDeviconAssetRequest,
  textChoices,
  type DeviconAssetMap,
  type DeviconAssetProvider,
  type ImageChoice,
  type LoadedDeviconAsset,
} from './devicon.js';
import { renderErrorSvg } from './render/error-svg.js';
import { escapeXml } from './util.js';

export type RuntimeName = 'workers' | 'docker';

export interface AppEnv {
  GITHUB_TOKENS?: string;
}

export interface AppOptions {
  /** Runtime font provider (Node filesystem loader or Workers bundled bytes). */
  fonts: FontProvider;
  /** Cache adapter; defaults to an in-memory LRU suitable for tests/local use. */
  cache?: CacheProvider;
  /** Fixed GitHub client (tests). Otherwise built from env/option tokens. */
  github?: GitHubClient;
  /** Devicon asset provider (tests). Otherwise fetched from the pinned CDN. */
  devicon?: DeviconAssetProvider;
  /** Fallback token list when the runtime env does not provide GITHUB_TOKENS. */
  tokens?: string | readonly string[];
  fetchImpl?: typeof fetch;
  runtime?: RuntimeName;
  /** Injectable clock for uptime reporting in tests. */
  now?: () => number;
}

export const SVG_CONTENT_TYPE = 'image/svg+xml; charset=utf-8';
export const SVG_CACHE_CONTROL =
  'public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400';
export const ERROR_CACHE_CONTROL = 'no-store, max-age=60';
const DATA_TTL_SECONDS = 4 * 60 * 60;
const SVG_TTL_SECONDS = 4 * 60 * 60;
const GITHUB_DATA_KEY_PREFIX = 'gh:user:';
const SVG_KEY_PREFIX = 'svg:';

interface ErrorHints {
  width: number;
  height: number;
  scheme: 'light' | 'dark';
}

function readErrorHints(raw: Record<string, string>): ErrorHints {
  const width = /^\d+$/.test(raw.width ?? '') ? Number(raw.width) : 840;
  const height = /^\d+$/.test(raw.height ?? '') ? Number(raw.height) : 420;
  return {
    width: Number.isFinite(width) ? width : 840,
    height: Number.isFinite(height) ? height : 420,
    scheme: raw.scheme === 'dark' ? 'dark' : 'light',
  };
}

function svgErrorResponse(
  message: string,
  status: number,
  hints: ErrorHints,
  title = 'Skill cloud unavailable',
): Response {
  const svg = renderErrorSvg({
    message,
    width: hints.width,
    height: hints.height,
    scheme: hints.scheme,
    title,
  });
  return new Response(svg, {
    status,
    headers: {
      'Content-Type': SVG_CONTENT_TYPE,
      'Cache-Control': ERROR_CACHE_CONTROL,
    },
  });
}

function jsonErrorResponse(
  message: string,
  status: number,
  title = 'Request failed',
): Response {
  return new Response(JSON.stringify({ error: message, title }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function toCloudConfig(query: ParsedQuery): CloudConfig {
  return {
    width: query.width,
    height: query.height,
    theme: query.theme,
    shape: query.shape,
    font: query.font,
    fillGaps: true,
    outputMode: 'path',
  };
}

function serializeSelections(selections: Record<string, string> | undefined): string {
  if (!selections) return '';
  return Object.entries(selections)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, variant]) => `${name}:${variant}`)
    .join(',');
}

function canonicalQuery(query: ParsedQuery): string {
  const skills = (query.skills ?? []).map((skill) => `${skill.name}:${skill.level}`).join(',');
  return [
    `mode=${query.mode}`,
    `username=${query.username ?? ''}`,
    `skills=${skills}`,
    `icons=${serializeSelections(query.icons)}`,
    `texts=${serializeSelections(query.texts)}`,
    `theme=${query.theme}`,
    `scheme=${query.scheme}`,
    `shape=${query.shape}`,
    `width=${query.width}`,
    `height=${query.height}`,
    `font=${query.font}`,
    `topics=${query.topics}`,
    `forks=${query.forks}`,
    `seed=${query.seed}`,
  ].join('&');
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input),
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function safeCacheGet(cache: CacheProvider, key: string): Promise<string | null> {
  try {
    return await cache.get(key);
  } catch {
    return null;
  }
}

async function safeCacheSet(
  cache: CacheProvider,
  key: string,
  value: string,
  ttlSeconds: number,
): Promise<void> {
  try {
    await cache.set(key, value, ttlSeconds);
  } catch {
    // Cache failures must never turn a valid SVG into an error response.
  }
}

function parseRawRepos(text: string): RawRepo[] | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed as RawRepo[];
  } catch {
    return null;
  }
}

function selectionForSkill(
  selections: Record<string, string> | undefined,
  skillName: string,
): string | undefined {
  if (!selections) return undefined;
  const key = skillName.trim().toLowerCase();
  if (key in selections) return selections[key];
  const asset = getDeviconAssets(skillName);
  if (!asset) return undefined;
  for (const [name, variant] of Object.entries(selections)) {
    if (getDeviconAssets(name)?.slug === asset.slug) return variant;
  }
  return undefined;
}

function applyQueryAssets(skills: readonly CloudSkill[], query: ParsedQuery): CloudSkill[] {
  if (!query.icons && !query.texts) return [...skills];
  return skills.map((skill) => {
    const icon = selectionForSkill(query.icons, skill.name);
    const text = selectionForSkill(query.texts, skill.name);
    if (icon === undefined && text === undefined) return skill;
    return {
      ...skill,
      ...(icon !== undefined ? { icon } : {}),
      ...(text !== undefined ? { text } : {}),
    };
  });
}

async function loadDeviconAssets(
  skills: readonly CloudSkill[],
  provider: DeviconAssetProvider,
): Promise<DeviconAssetMap> {
  const requests = new Map<string, { slug: string; variant: string }>();
  for (const skill of skills) {
    if (skill.icon !== undefined) {
      const request = resolveDeviconAssetRequest(skill.name, 'icons', skill.icon);
      if (request) requests.set(request.key, { slug: request.slug, variant: request.variant });
    }
    if (skill.text !== undefined) {
      const request = resolveDeviconAssetRequest(skill.name, 'texts', skill.text);
      if (request) requests.set(request.key, { slug: request.slug, variant: request.variant });
    }
  }
  if (requests.size === 0) return new Map();
  const loaded = await Promise.all(
    [...requests.entries()].map(async ([key, request]) => {
      try {
        return [key, await provider.get(request.slug, request.variant)] as const;
      } catch {
        return [key, null] as const;
      }
    }),
  );
  const assets = new Map<string, LoadedDeviconAsset>();
  for (const [key, asset] of loaded) {
    if (asset) assets.set(key, asset);
  }
  return assets;
}

interface PreviewSkillRow {
  name: string;
  level: string;
  /** Present (even as "default") when the Icon checkbox is enabled. */
  icon?: string;
  /** Present (even as "default") when the Text checkbox is enabled. */
  text?: string;
}

function skillNameOptions(selected: string): string {
  const names =
    selected === '' || PREVIEW_SKILL_NAMES.includes(selected)
      ? PREVIEW_SKILL_NAMES
      : [...PREVIEW_SKILL_NAMES, selected].sort((a, b) => a.localeCompare(b));
  const placeholder = `<option value=""${selected === '' ? ' selected' : ''}>Select skill</option>`;
  const options = names
    .filter((name) => name !== '')
    .map(
      (name) =>
        `<option value="${escapeXml(name)}"${name === selected ? ' selected' : ''}>${escapeXml(name)}</option>`,
    )
    .join('');
  return placeholder + options;
}

function skillLevelOptions(selected: string): string {
  return Array.from({ length: 10 }, (_, index) => String(index + 1))
    .map(
      (level) =>
        `<option value="${level}"${level === selected ? ' selected' : ''}>${level}</option>`,
    )
    .join('');
}

function imageChoiceOptions(
  choices: readonly ImageChoice[],
  selectedValue = 'default',
): string {
  const active = choices.some((choice) => choice.value === selectedValue)
    ? selectedValue
    : 'default';
  return choices
    .map((choice) => {
      const selected = choice.value === active ? ' selected' : '';
      const src = choice.src ? ` data-src="${escapeXml(choice.src)}"` : '';
      return (
        `<option value="${escapeXml(choice.value)}"${src}${selected}>` +
        `${escapeXml(choice.label)}</option>`
      );
    })
    .join('');
}

function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function previewAssetSelections(raw: string): Map<string, string> {
  const selections = new Map<string, string>();
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.lastIndexOf(':');
    if (separator <= 0 || separator === trimmed.length - 1) continue;
    const name = trimmed.slice(0, separator).trim();
    const variant = trimmed.slice(separator + 1).trim().toLowerCase();
    if (!name || !variant) continue;
    const key = name.toLowerCase();
    if (!selections.has(key)) selections.set(key, variant);
    const asset = getDeviconAssets(name);
    if (asset && !selections.has(asset.slug)) selections.set(asset.slug, variant);
  }
  return selections;
}

function previewAssetFor(selections: Map<string, string>, skillName: string): string | undefined {
  if (selections.size === 0 || !skillName) return undefined;
  const key = skillName.trim().toLowerCase();
  if (selections.has(key)) return selections.get(key);
  const asset = getDeviconAssets(skillName);
  if (asset && selections.has(asset.slug)) return selections.get(asset.slug);
  return undefined;
}

/** Parse prefilled skills tolerantly so the playground can still load invalid URLs. */
function previewSkillRows(
  raw: string,
  iconSelections: Map<string, string> = new Map(),
  textSelections: Map<string, string> = new Map(),
): PreviewSkillRow[] {
  const rows: PreviewSkillRow[] = [];
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.lastIndexOf(':');
    const name = (separator > 0 ? trimmed.slice(0, separator) : trimmed).trim();
    if (!name) continue;
    const levelText = separator > 0 ? trimmed.slice(separator + 1).trim() : '';
    const level = /^\d+$/.test(levelText) && Number(levelText) >= 1 && Number(levelText) <= 10
      ? levelText
      : '5';
    const icon = previewAssetFor(iconSelections, name);
    const text = previewAssetFor(textSelections, name);
    rows.push({
      name,
      level,
      ...(icon !== undefined ? { icon } : {}),
      ...(text !== undefined ? { text } : {}),
    });
  }
  return rows;
}

function previewSkillRowHtml(row: PreviewSkillRow): string {
  const iconChecked = row.icon !== undefined;
  const textChecked = row.text !== undefined;
  return (
    `<div class="skill-row">` +
    `<button class="remove-skill" type="button" title="Remove skill" aria-label="Remove skill">X</button>` +
    `<select class="skill-name" aria-label="Skill name">${skillNameOptions(row.name)}</select>` +
    `<select class="skill-level" aria-label="Skill level">${skillLevelOptions(row.level)}</select>` +
    `<div class="asset-field">` +
    `<label class="asset-toggle"><input class="icon-toggle" type="checkbox"${iconChecked ? ' checked' : ''}> Icon</label>` +
    `<select class="icon-select asset-select" aria-label="Icon image"${iconChecked ? '' : ' disabled'}>` +
    `${imageChoiceOptions(iconChoices(row.name), row.icon)}</select>` +
    `</div>` +
    `<div class="asset-field">` +
    `<label class="asset-toggle"><input class="text-toggle" type="checkbox"${textChecked ? ' checked' : ''}> Text</label>` +
    `<select class="text-select asset-select" aria-label="Text image"${textChecked ? '' : ' disabled'}>` +
    `${imageChoiceOptions(textChoices(row.name), row.text)}</select>` +
    `</div>` +
    `</div>`
  );
}

function previewHtml(requestUrl: string): string {
  const url = new URL(requestUrl);
  const params = url.searchParams;
  const hasParams = [...params.keys()].length > 0;
  const get = (key: string, fallback: string): string => params.get(key) ?? fallback;
  const mode = hasParams ? get('mode', 'auto') : 'manual';
  const skills = get('skills', '');
  const iconSelections = previewAssetSelections(get('icons', ''));
  const textSelections = previewAssetSelections(get('texts', ''));
  const skillRows = previewSkillRows(skills, iconSelections, textSelections);
  if (skillRows.length === 0) skillRows.push({ name: '', level: '5' });
  const skillRowsHtml = skillRows.map(previewSkillRowHtml).join('\n          ');
  const username = get('username', '');
  const theme = get('theme', 'coral-navy');
  const scheme = get('scheme', 'light');
  const shape = get('shape', 'rectangle');
  const width = get('width', '840');
  const height = get('height', '420');
  const font = get('font', 'condensed');
  const seed = get('seed', '42');
  const topics = get('topics', 'true') !== 'false';
  const forks = get('forks', 'false') === 'true';

  const themeOptions = ['coral-navy', 'warm-earth', 'github-modern', 'ocean-teal', 'monochrome']
    .map(
      (name) =>
        `<option value="${name}"${name === theme ? ' selected' : ''}>${name}</option>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>github-skill-cloud preview</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; background: #f6f8fa; color: #1f2328; }
  main { max-width: 1120px; margin: 0 auto; padding: 24px; display: grid; gap: 20px; grid-template-columns: 320px 1fr; }
  @media (max-width: 860px) { main { grid-template-columns: 1fr; } }
  h1 { margin: 0; font-size: 20px; }
  .card { background: #fff; border: 1px solid #d0d7de; border-radius: 10px; padding: 16px; }
  .fields { display: grid; gap: 10px; }
  label { display: grid; gap: 4px; font-size: 12px; font-weight: 600; }
  input, select { font: inherit; padding: 6px 8px; border: 1px solid #d0d7de; border-radius: 6px; background: #fff; color: inherit; }
  .check { display: flex; align-items: center; gap: 6px; font-size: 13px; }
  .check input { width: auto; }
  button { font: inherit; padding: 8px 12px; border-radius: 6px; border: 0; background: #0969da; color: #fff; cursor: pointer; font-weight: 600; }
  .preview { display: grid; gap: 12px; place-items: center; }
  .preview img { max-width: 100%; height: auto; border-radius: 8px; border: 1px solid #d0d7de; background: #fff; }
  .preview.dark img { background: #0d1117; }
  pre { width: 100%; box-sizing: border-box; overflow: auto; background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 8px; padding: 10px; font-size: 12px; margin: 0; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .field { display: grid; gap: 4px; font-size: 12px; font-weight: 600; }
  .field-head { display: flex; align-items: center; justify-content: space-between; }
  .field-hint { margin: 0; min-height: 16px; font-size: 12px; font-weight: 400; color: #57606a; }
  .field-hint.error { color: #cf222e; }
  .icon-btn { padding: 2px 9px; line-height: 1.4; background: #f6f8fa; color: #1f2328; border: 1px solid #d0d7de; }
  .skill-rows { display: grid; gap: 8px; }
  .skill-row { display: grid; grid-template-columns: 28px minmax(0, 1fr) 58px; gap: 6px; align-items: center; padding: 8px; border: 1px solid #eaeef2; border-radius: 8px; }
  .skill-row select { min-width: 0; padding: 6px 4px; }
  .asset-field { grid-column: 1 / -1; display: grid; grid-template-columns: 54px minmax(0, 1fr); gap: 6px; align-items: center; }
  .asset-toggle { display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; }
  .asset-toggle input { width: auto; margin: 0; }
  .asset-select { padding: 4px 6px; font-size: 12px; }
  .asset-select:disabled { background: #f6f8fa; color: #8c959f; cursor: not-allowed; opacity: 0.75; }
  .remove-skill { padding: 2px 0; line-height: 1.4; background: transparent; border-color: transparent; color: #57606a; }
  .remove-skill:hover { background: #eaeef2; color: #1f2328; }
  .seed-row { display: grid; grid-template-columns: 1fr auto; gap: 6px; }
  .secondary { background: #f6f8fa; color: #1f2328; border: 1px solid #d0d7de; }
</style>
</head>
<body>
<main>
  <section class="card">
    <h1>Skill cloud preview</h1>
    <p style="font-size:13px;color:#57606a;margin:8px 0 14px">Choose parameters, then copy the snippet into your profile README. Manual mode works without a server token; loading a GitHub username requires GITHUB_TOKENS on the server.</p>
    <div class="fields">
      <label>Mode
        <select id="mode">
          <option value="manual"${mode === 'manual' ? ' selected' : ''}>manual (skills only)</option>
          <option value="auto"${mode === 'auto' ? ' selected' : ''}>auto (GitHub user)</option>
          <option value="hybrid"${mode === 'hybrid' ? ' selected' : ''}>hybrid (GitHub + overrides)</option>
        </select>
      </label>
      <label>GitHub username
        <input id="username" value="${escapeXml(username)}" placeholder="octocat" aria-describedby="skills-status">
      </label>
      <p id="skills-status" class="field-hint" role="status" aria-live="polite">Enter a GitHub username to load detected skills and levels, or add skills manually.</p>
      <div class="field">
        <div class="field-head">
          <span>Skills</span>
          <button id="add-skill" class="icon-btn" type="button" title="Add skill" aria-label="Add skill">+</button>
        </div>
        <div id="skills-list" class="skill-rows">
          ${skillRowsHtml}
        </div>
        <template id="skill-row-template">
          ${previewSkillRowHtml({ name: '', level: '5' })}
        </template>
      </div>
      <div class="row">
        <label>Theme
          <select id="theme">${themeOptions}</select>
        </label>
        <label>Scheme
          <select id="scheme">
            <option value="light"${scheme === 'light' ? ' selected' : ''}>light</option>
            <option value="dark"${scheme === 'dark' ? ' selected' : ''}>dark</option>
          </select>
        </label>
      </div>
      <div class="row">
        <label>Shape
          <select id="shape">
            <option value="rectangle"${shape === 'rectangle' ? ' selected' : ''}>rectangle</option>
            <option value="ellipse"${shape === 'ellipse' ? ' selected' : ''}>ellipse</option>
          </select>
        </label>
        <label>Font
          <select id="font">
            <option value="condensed"${font === 'condensed' ? ' selected' : ''}>condensed</option>
            <option value="sans"${font === 'sans' ? ' selected' : ''}>sans</option>
            <option value="mono"${font === 'mono' ? ' selected' : ''}>mono</option>
          </select>
        </label>
      </div>
      <div class="row">
        <label>Width (400-1200)
          <input id="width" type="number" min="400" max="1200" value="${escapeXml(width)}">
        </label>
        <label>Height (200-800)
          <input id="height" type="number" min="200" max="800" value="${escapeXml(height)}">
        </label>
      </div>
      <div class="field">
        <label for="seed">Seed</label>
        <div class="seed-row">
          <input id="seed" type="number" min="0" max="4294967295" value="${escapeXml(seed)}">
          <button id="random-seed" class="secondary" type="button">Random</button>
        </div>
      </div>
      <label class="check"><input id="topics" type="checkbox"${topics ? ' checked' : ''}> Include repository topics</label>
      <label class="check"><input id="forks" type="checkbox"${forks ? ' checked' : ''}> Include forked repositories</label>
      <button id="copy" type="button">Copy README snippet</button>
    </div>
  </section>
  <section class="preview card" id="preview">
    <img id="cloud" alt="Skill cloud preview">
    <pre id="snippet"></pre>
  </section>
</main>
<script>
(function () {
  var base = location.origin + '/api';
  var DEVICON_BASE = ${JSON.stringify(DEVICON_ICON_BASE_URL)};
  var DEVICON_ASSETS = ${jsonForScript(deviconClientData())};
  function build() {
    var mode = document.getElementById('mode').value;
    var params = new URLSearchParams();
    params.set('mode', mode);
    if (mode !== 'manual') {
      var username = document.getElementById('username').value.trim();
      if (username) params.set('username', username);
    }
    if (mode !== 'auto') {
      var skills = collectSkills();
      if (skills) params.set('skills', skills);
    }
    var icons = collectAssets('icon');
    if (icons) params.set('icons', icons);
    var texts = collectAssets('text');
    if (texts) params.set('texts', texts);
    params.set('theme', document.getElementById('theme').value);
    params.set('scheme', document.getElementById('scheme').value);
    params.set('shape', document.getElementById('shape').value);
    params.set('width', document.getElementById('width').value);
    params.set('height', document.getElementById('height').value);
    params.set('font', document.getElementById('font').value);
    params.set('seed', document.getElementById('seed').value);
    if (!document.getElementById('topics').checked) params.set('topics', 'false');
    if (document.getElementById('forks').checked) params.set('forks', 'true');
    return base + '?' + params.toString();
  }
  var img = document.getElementById('cloud');
  var snippet = document.getElementById('snippet');
  var preview = document.getElementById('preview');
  var skillsList = document.getElementById('skills-list');
  var usernameInput = document.getElementById('username');
  var modeSelect = document.getElementById('mode');
  var topicsInput = document.getElementById('topics');
  var forksInput = document.getElementById('forks');
  var statusEl = document.getElementById('skills-status');
  var loadTimer = null;
  var loadSeq = 0;
  var loadedKey = '';
  var loadedSkills = null;
  var loadedUsername = '';
  function collectSkills() {
    var parts = [];
    skillsList.querySelectorAll('.skill-row').forEach(function (row) {
      var name = row.querySelector('.skill-name').value.trim();
      if (!name) return;
      var level = row.querySelector('.skill-level').value.trim() || '5';
      parts.push(name + ':' + level);
    });
    return parts.join(',');
  }
  function collectAssets(kind) {
    var parts = [];
    skillsList.querySelectorAll('.skill-row').forEach(function (row) {
      var name = row.querySelector('.skill-name').value.trim();
      if (!name) return;
      var toggle = row.querySelector(kind === 'icon' ? '.icon-toggle' : '.text-toggle');
      if (!toggle.checked) return;
      var select = row.querySelector(kind === 'icon' ? '.icon-select' : '.text-select');
      parts.push(name + ':' + (select.value || 'default'));
    });
    return parts.join(',');
  }
  function assetLabel(value) {
    if (value === 'default') return 'Default';
    return value.split('-').map(function (part) {
      return part ? part.charAt(0).toUpperCase() + part.slice(1) : part;
    }).join(' ');
  }
  function deviconAssetFor(skillName) {
    var raw = skillName.trim().toLowerCase();
    if (!raw) return null;
    return DEVICON_ASSETS[raw] || DEVICON_ASSETS[raw.replace(/[^a-z0-9+#]/g, '')] || null;
  }
  function setAssetOptions(select, kind, skillName) {
    var previous = select.value || 'default';
    var asset = deviconAssetFor(skillName);
    var variants = asset ? (kind === 'icon' ? asset.icons : asset.texts) : [];
    var choices = ['default'].concat(variants);
    select.innerHTML = '';
    choices.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = assetLabel(value);
      if (asset && value !== 'default') {
        option.setAttribute(
          'data-src',
          DEVICON_BASE + '/' + asset.slug + '/' + asset.slug + '-' + value + '.svg'
        );
      }
      select.appendChild(option);
    });
    select.value = choices.indexOf(previous) >= 0 ? previous : 'default';
  }
  function syncRowAssets(row, resetChoices) {
    var skillName = row.querySelector('.skill-name').value;
    if (resetChoices) {
      setAssetOptions(row.querySelector('.icon-select'), 'icon', skillName);
      setAssetOptions(row.querySelector('.text-select'), 'text', skillName);
    }
    row.querySelector('.icon-select').disabled = !row.querySelector('.icon-toggle').checked;
    row.querySelector('.text-select').disabled = !row.querySelector('.text-toggle').checked;
  }
  var rowTemplate = document.getElementById('skill-row-template');
  function addSkillRow() {
    var row = rowTemplate.content.firstElementChild.cloneNode(true);
    skillsList.appendChild(row);
    return row.querySelector('.skill-name');
  }
  function setStatus(message, isError) {
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.classList.toggle('error', !!isError);
  }
  function ensureEditableMode() {
    if (modeSelect.value === 'auto' && usernameInput.value.trim()) {
      modeSelect.value = 'manual';
    }
  }
  function hasOption(select, value) {
    for (var i = 0; i < select.options.length; i += 1) {
      if (select.options[i].value === value) return true;
    }
    return false;
  }
  function setSkillNameValue(select, value) {
    if (!hasOption(select, value)) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    }
    select.value = value;
  }
  function snapshotAssetState() {
    var state = {};
    skillsList.querySelectorAll('.skill-row').forEach(function (row) {
      var name = row.querySelector('.skill-name').value.trim().toLowerCase();
      if (!name) return;
      state[name] = {
        iconChecked: row.querySelector('.icon-toggle').checked,
        iconValue: row.querySelector('.icon-select').value || 'default',
        textChecked: row.querySelector('.text-toggle').checked,
        textValue: row.querySelector('.text-select').value || 'default'
      };
    });
    return state;
  }
  function collectExistingSkills() {
    var items = [];
    skillsList.querySelectorAll('.skill-row').forEach(function (row) {
      var name = row.querySelector('.skill-name').value.trim();
      if (!name) return;
      var level = Number(row.querySelector('.skill-level').value);
      items.push({ name: name, level: level >= 1 && level <= 10 ? level : 5 });
    });
    return items;
  }
  function clampLevel(level) {
    var number = Math.round(Number(level));
    if (!isFinite(number) || number < 1) return 1;
    if (number > 10) return 10;
    return number;
  }
  function sortSkills(a, b) {
    if (b.level !== a.level) return b.level - a.level;
    var byName = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    return byName !== 0 ? byName : a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  }
  function replaceSkillRows(rows) {
    var saved = snapshotAssetState();
    skillsList.innerHTML = '';
    rows.forEach(function (item) {
      var row = rowTemplate.content.firstElementChild.cloneNode(true);
      setSkillNameValue(row.querySelector('.skill-name'), item.name);
      row.querySelector('.skill-level').value = String(clampLevel(item.level));
      skillsList.appendChild(row);
      syncRowAssets(row, true);
      var prior = saved[item.name.trim().toLowerCase()];
      var iconToggle = row.querySelector('.icon-toggle');
      var iconSelect = row.querySelector('.icon-select');
      var textToggle = row.querySelector('.text-toggle');
      var textSelect = row.querySelector('.text-select');
      if (prior) {
        iconToggle.checked = !!prior.iconChecked;
        iconSelect.value = hasOption(iconSelect, prior.iconValue) ? prior.iconValue : 'default';
        textToggle.checked = !!prior.textChecked;
        textSelect.value = hasOption(textSelect, prior.textValue) ? prior.textValue : 'default';
      }
      syncRowAssets(row, false);
    });
    if (!skillsList.querySelector('.skill-row')) addSkillRow();
  }
  function applyLoadedSkills(skills) {
    var detected = [];
    var seenDetected = {};
    skills.forEach(function (skill) {
      if (!skill || typeof skill.name !== 'string') return;
      var name = skill.name.trim();
      if (!name) return;
      var key = name.toLowerCase();
      if (seenDetected[key]) return;
      seenDetected[key] = true;
      detected.push({ name: name, level: clampLevel(skill.level) });
    });
    var result = [];
    if (modeSelect.value === 'hybrid') {
      var existing = collectExistingSkills();
      var existingByKey = {};
      existing.forEach(function (item) {
        var key = item.name.toLowerCase();
        if (!existingByKey[key]) existingByKey[key] = item;
      });
      var seen = {};
      detected.forEach(function (item) {
        var key = item.name.toLowerCase();
        seen[key] = true;
        var override = existingByKey[key];
        result.push(override ? { name: override.name, level: override.level } : item);
      });
      existing.forEach(function (item) {
        var key = item.name.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        result.push(item);
      });
    } else {
      result = detected;
    }
    result.sort(sortSkills);
    replaceSkillRows(result);
  }
  function setLoadedStatus(username) {
    var count = loadedSkills ? loadedSkills.length : 0;
    setStatus(
      'Loaded ' + count + ' skill' + (count === 1 ? '' : 's') +
        ' from @' + (username || loadedUsername || usernameInput.value.trim()) + '.',
      false
    );
  }
  function loadUsernameSkills(reapplyLoaded) {
    var username = usernameInput.value.trim();
    if (!username) return Promise.resolve(false);
    var key = username.toLowerCase() + '|' + topicsInput.checked + '|' + forksInput.checked;
    if (key === loadedKey && loadedSkills) {
      if (reapplyLoaded) {
        applyLoadedSkills(loadedSkills);
        setLoadedStatus(loadedUsername);
        update();
      }
      return Promise.resolve(true);
    }
    var seq = ++loadSeq;
    setStatus('Loading skills from @' + username + '…', false);
    var url = base + '/skills?username=' + encodeURIComponent(username) +
      '&topics=' + (topicsInput.checked ? 'true' : 'false') +
      '&forks=' + (forksInput.checked ? 'true' : 'false');
    return fetch(url)
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          return { ok: response.ok, status: response.status, data: data };
        });
      })
      .then(function (result) {
        if (seq !== loadSeq) return false;
        if (!result.ok) {
          var message = result.data && result.data.error
            ? result.data.error
            : 'Could not load GitHub skills (HTTP ' + result.status + ').';
          setStatus(message, true);
          update();
          return false;
        }
        var skills = result.data && Array.isArray(result.data.skills) ? result.data.skills : [];
        loadedKey = key;
        loadedSkills = skills;
        loadedUsername = result.data && result.data.username ? result.data.username : username;
        applyLoadedSkills(skills);
        setLoadedStatus(loadedUsername);
        update();
        return true;
      })
      .catch(function () {
        if (seq !== loadSeq) return false;
        setStatus('Could not reach the skills endpoint.', true);
        update();
        return false;
      });
  }
  function scheduleUsernameLoad(delay) {
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    var username = usernameInput.value.trim();
    if (!username) {
      loadSeq += 1;
      loadedKey = '';
      loadedSkills = null;
      loadedUsername = '';
      setStatus('', false);
      update();
      return;
    }
    if (modeSelect.value === 'manual') return;
    setStatus('Loading skills from @' + username + '…', false);
    loadTimer = setTimeout(function () {
      loadTimer = null;
      loadUsernameSkills();
    }, delay);
  }
  function hasReadyInput() {
    var mode = document.getElementById('mode').value;
    if (mode !== 'manual' && !document.getElementById('username').value.trim()) return false;
    if (mode !== 'auto' && !collectSkills()) return false;
    return true;
  }
  function update() {
    preview.classList.toggle('dark', document.getElementById('scheme').value === 'dark');
    if (!hasReadyInput()) {
      img.removeAttribute('src');
      img.style.display = 'none';
      snippet.style.display = 'none';
      snippet.textContent = '';
      return;
    }
    img.style.display = '';
    snippet.style.display = '';
    var light = build();
    var darkParams = new URLSearchParams(new URL(light).search);
    darkParams.set('scheme', 'dark');
    var dark = base + '?' + darkParams.toString();
    img.src = light;
    snippet.textContent =
      '<picture>\\n' +
      '  <source media="(prefers-color-scheme: dark)" srcset="' + dark + '">\\n' +
      '  <source media="(prefers-color-scheme: light)" srcset="' + light + '">\\n' +
      '  <img alt="GitHub Skill Cloud" src="' + light + '" width="100%">\\n' +
      '</picture>\\n\\n' +
      '![GitHub Skill Cloud](' + light + ')';
  }
  document.querySelectorAll('input:not(.skill-name):not(.skill-level):not(.icon-toggle):not(.text-toggle):not(#username):not(#topics):not(#forks), select:not(.skill-name):not(.skill-level):not(.icon-select):not(.text-select):not(#mode)').forEach(function (el) {
    el.addEventListener(el.type === 'number' || el.type === 'text' || el.tagName === 'INPUT' && !el.type ? 'input' : 'change', update);
  });
  usernameInput.addEventListener('input', function () {
    if (modeSelect.value === 'manual' && usernameInput.value.trim()) {
      modeSelect.value = 'auto';
    }
    scheduleUsernameLoad(450);
  });
  usernameInput.addEventListener('change', function () {
    if (modeSelect.value === 'manual' && usernameInput.value.trim()) {
      modeSelect.value = 'auto';
    }
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (!usernameInput.value.trim()) {
      scheduleUsernameLoad(0);
      return;
    }
    loadUsernameSkills();
  });
  modeSelect.addEventListener('change', function () {
    var hadPending = false;
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
      hadPending = true;
    }
    var username = usernameInput.value.trim();
    if (modeSelect.value === 'manual') {
      if (hadPending) setStatus('', false);
      update();
      return;
    }
    if (!username) {
      update();
      return;
    }
    // Re-apply already fetched skills so auto resets and hybrid merges take effect.
    loadUsernameSkills(true);
  });
  function onSourceFilterChange() {
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (modeSelect.value !== 'manual' && usernameInput.value.trim()) {
      loadUsernameSkills();
      return;
    }
    update();
  }
  topicsInput.addEventListener('change', onSourceFilterChange);
  forksInput.addEventListener('change', onSourceFilterChange);
  skillsList.addEventListener('change', function (event) {
    var target = event.target;
    var row = target.closest('.skill-row');
    if (row) {
      if (target.classList.contains('skill-name')) {
        syncRowAssets(row, true);
        ensureEditableMode();
      } else if (target.classList.contains('skill-level')) {
        ensureEditableMode();
      } else if (target.classList.contains('icon-toggle') || target.classList.contains('text-toggle')) {
        syncRowAssets(row, false);
      }
    }
    update();
  });
  skillsList.addEventListener('click', function (event) {
    var button = event.target.closest('.remove-skill');
    if (!button) return;
    var row = button.closest('.skill-row');
    if (row) row.remove();
    if (!skillsList.querySelector('.skill-row')) addSkillRow();
    ensureEditableMode();
    update();
  });
  document.getElementById('add-skill').addEventListener('click', function () {
    ensureEditableMode();
    addSkillRow().focus();
    update();
  });
  document.getElementById('random-seed').addEventListener('click', function () {
    var values = new Uint32Array(1);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(values);
    } else {
      values[0] = Math.floor(Math.random() * 4294967296);
    }
    document.getElementById('seed').value = String(values[0]);
    update();
  });
  document.getElementById('copy').addEventListener('click', function () {
    if (navigator.clipboard) navigator.clipboard.writeText(snippet.textContent || '');
  });
  if (modeSelect.value !== 'manual' && usernameInput.value.trim()) {
    loadUsernameSkills();
  } else {
    update();
  }
})();
</script>
</body>
</html>
`;
}

export function createApp(options: AppOptions): Hono<{ Bindings: AppEnv }> {
  if (!options.fonts) throw new Error('createApp requires a font provider');
  const app = new Hono<{ Bindings: AppEnv }>();
  const cache = options.cache ?? createMemoryCache();
  const now = options.now ?? Date.now;
  const startedAt = now();
  const runtime: RuntimeName = options.runtime ?? 'docker';
  const fallbackTokens: string[] =
    typeof options.tokens === 'string'
      ? parseTokens(options.tokens)
      : [...(options.tokens ?? [])];
  const clients = new Map<string, GitHubClient>();
  const deviconProvider =
    options.devicon ?? createFetchDeviconAssetProvider({ fetchImpl: options.fetchImpl });

  const resolveClient = (env: AppEnv | undefined): GitHubClient => {
    if (options.github) return options.github;
    const tokens = env?.GITHUB_TOKENS ? parseTokens(env.GITHUB_TOKENS) : fallbackTokens;
    if (tokens.length === 0) {
      return createGitHubClient({ tokens: [], fetchImpl: options.fetchImpl });
    }
    const key = tokens.join('\n');
    let client = clients.get(key);
    if (!client) {
      client = createGitHubClient({ tokens, fetchImpl: options.fetchImpl });
      clients.set(key, client);
    }
    return client;
  };

  type GitHubReposResult =
    | { ok: true; repos: RawRepo[] }
    | { ok: false; status: number; message: string; title: string };

  const loadGitHubRepos = async (
    username: string,
    env: AppEnv | undefined,
  ): Promise<GitHubReposResult> => {
    const dataKey = `${GITHUB_DATA_KEY_PREFIX}${username}`;
    const cachedData = await safeCacheGet(cache, dataKey);
    let repos = cachedData ? parseRawRepos(cachedData) : null;
    if (!repos) {
      try {
        repos = await resolveClient(env).fetchRepos(username);
      } catch (error) {
        if (error instanceof GitHubNotFoundError) {
          return { ok: false, status: 404, message: error.message, title: 'GitHub user not found' };
        }
        if (error instanceof GitHubRateLimitError) {
          return {
            ok: false,
            status: 503,
            message: error.message,
            title: 'GitHub rate limit reached',
          };
        }
        if (error instanceof GitHubAuthError) {
          return {
            ok: false,
            status: 503,
            message: `${error.message}. Use ?mode=manual&skills=Name:Level for manual mode.`,
            title: 'GitHub is not configured',
          };
        }
        if (error instanceof GitHubError) {
          return { ok: false, status: error.status, message: error.message, title: 'GitHub request failed' };
        }
        return {
          ok: false,
          status: 502,
          message: 'GitHub API could not be reached. Please try again shortly.',
          title: 'GitHub request failed',
        };
      }
      await safeCacheSet(cache, dataKey, JSON.stringify(repos), DATA_TTL_SECONDS);
    }
    return { ok: true, repos };
  };

  const handler = async (c: {
    req: { url: string };
    env: AppEnv;
  }): Promise<Response> => {
    let raw: Record<string, string> = {};
    let query: ParsedQuery;
    try {
      raw = searchParamsToObject(new URL(c.req.url).searchParams);
      query = parseQuery(raw);
    } catch (error) {
      const hints = readErrorHints(raw);
      if (error instanceof QueryError) {
        return svgErrorResponse(error.message, 400, hints, 'Invalid request');
      }
      return svgErrorResponse('Could not parse request parameters.', 400, hints);
    }
    const hints: ErrorHints = { width: query.width, height: query.height, scheme: query.scheme };

    const cacheKey = `${SVG_KEY_PREFIX}${await sha256Hex(canonicalQuery(query))}`;
    const cachedSvg = await safeCacheGet(cache, cacheKey);
    if (cachedSvg) {
      return new Response(cachedSvg, {
        status: 200,
        headers: {
          'Content-Type': SVG_CONTENT_TYPE,
          'Cache-Control': SVG_CACHE_CONTROL,
          'X-Cache': 'HIT',
        },
      });
    }

    let skills: CloudSkill[];
    if (query.mode === 'manual') {
      skills = query.skills ?? [];
    } else {
      const username = query.username!;
      const reposResult = await loadGitHubRepos(username, c.env);
      if (!reposResult.ok) {
        return svgErrorResponse(
          reposResult.message,
          reposResult.status,
          hints,
          reposResult.title,
        );
      }
      skills = aggregateRepos(reposResult.repos, {
        includeForks: query.forks,
        includeTopics: query.topics,
        manual: query.mode === 'hybrid' ? query.skills : undefined,
      });
      if (skills.length === 0) {
        return svgErrorResponse(
          `No languages or topics were found for GitHub user "${username}". Try enabling forks or topics, or use manual mode.`,
          422,
          hints,
          'No skills found',
        );
      }
    }

    let svg: string;
    try {
      const skillsWithAssets = applyQueryAssets(skills, query);
      const assets = await loadDeviconAssets(skillsWithAssets, deviconProvider);
      const rendered = renderScheme({
        skills: skillsWithAssets,
        config: toCloudConfig(query),
        scheme: query.scheme,
        seed: query.seed,
        fonts: options.fonts,
        assets,
      });
      svg = rendered.svg;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to render SVG';
      return svgErrorResponse(message, 500, hints, 'Render failed');
    }

    await safeCacheSet(cache, cacheKey, svg, SVG_TTL_SECONDS);
    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': SVG_CONTENT_TYPE,
        'Cache-Control': SVG_CACHE_CONTROL,
        'X-Cache': 'MISS',
      },
    });
  };

  app.get('/api', (c) => handler({ req: { url: c.req.url }, env: c.env }));
  app.get('/api/cloud', (c) => handler({ req: { url: c.req.url }, env: c.env }));

  app.get('/health', (c) => {
    const client = resolveClient(c.env);
    const rateLimit = client.getRateLimit();
    return c.json(
      {
        status: 'ok',
        runtime,
        uptime: Math.max(0, Math.floor((now() - startedAt) / 1000)),
        github: {
          rateLimit,
        },
      },
      200,
      {
        'Cache-Control': 'no-store',
      },
    );
  });

  app.get('/api/skills', async (c) => {
    const raw = searchParamsToObject(new URL(c.req.url).searchParams);
    let query: ParsedQuery;
    try {
      if (!raw.username || raw.username.trim().length === 0) {
        throw new QueryError(['username is required']);
      }
      const input: Record<string, unknown> = { mode: 'auto', username: raw.username };
      if (raw.topics !== undefined) input.topics = raw.topics;
      if (raw.forks !== undefined) input.forks = raw.forks;
      query = parseQuery(input);
    } catch (error) {
      if (error instanceof QueryError) {
        return jsonErrorResponse(error.message, 400, 'Invalid request');
      }
      return jsonErrorResponse('Could not parse request parameters.', 400, 'Invalid request');
    }

    const username = query.username!;
    const reposResult = await loadGitHubRepos(username, c.env);
    if (!reposResult.ok) {
      return jsonErrorResponse(reposResult.message, reposResult.status, reposResult.title);
    }
    const skills = aggregateRepos(reposResult.repos, {
      includeForks: query.forks,
      includeTopics: query.topics,
    });
    if (skills.length === 0) {
      return jsonErrorResponse(
        `No languages or topics were found for GitHub user "${username}". Try enabling forks or topics, or use manual mode.`,
        422,
        'No skills found',
      );
    }
    return new Response(
      JSON.stringify({
        username,
        skills: skills.map((skill) => ({
          name: skill.name,
          level: skill.level,
          category: skill.category,
        })),
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  });

  app.get('/api/preview', (c) => {
    return new Response(previewHtml(c.req.url), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  });

  app.notFound((c) => {
    if (c.req.path.startsWith('/api')) {
      return svgErrorResponse(`Unknown endpoint "${c.req.path}".`, 404, {
        width: 840,
        height: 420,
        scheme: 'light',
      });
    }
    return c.text('Not found', 404);
  });

  app.onError((error, c) => {
    if (c.req.path.startsWith('/api')) {
      return svgErrorResponse(
        error instanceof Error ? error.message : 'Unexpected server error',
        500,
        { width: 840, height: 420, scheme: 'light' },
        'Server error',
      );
    }
    return c.text('Internal server error', 500);
  });

  return app;
}
