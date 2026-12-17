import { CANVAS_ASPECT_RATIO } from '../config/query.js';
import { DEVICON_ICON_BASE_URL, deviconClientData } from '../devicon.js';
import { escapeXml } from '../util.js';
import {
  previewAssetSelections,
  previewSkillRowHtml,
  previewSkillRows,
  previewTextColorSelections,
} from './rows.js';

function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function previewRangeValue(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function renderPreviewHtml(requestUrl: string): string {
  const url = new URL(requestUrl);
  const params = url.searchParams;
  const get = (key: string, fallback: string): string => params.get(key) ?? fallback;
  const skills = get('skills', '');
  const iconSelections = previewAssetSelections(get('icons', ''));
  const textSelections = previewAssetSelections(get('texts', ''));
  const textColorSelections = previewTextColorSelections(get('textColors', ''));
  const skillRows = previewSkillRows(skills, iconSelections, textSelections, textColorSelections);
  if (skillRows.length === 0) skillRows.push({ name: '', level: '5' });
  const skillRowsHtml = skillRows.map(previewSkillRowHtml).join('\n          ');
  const username = get('username', '');
  const theme = get('theme', 'coral-navy');
  const scheme = get('scheme', 'light');
  const shape = get('shape', 'rectangle');
  const size = previewRangeValue(get('size', get('width', '840')), 400, 1200, 840);
  const sizeHeight = size / CANVAS_ASPECT_RATIO;
  const x = previewRangeValue(get('x', '0'), -50, 50, 0);
  const y = previewRangeValue(get('y', '0'), -50, 50, 0);
  const font = get('font', 'condensed');
  const seed = get('seed', '42');
  const topics = get('topics', 'true') !== 'false';
  const forks = get('forks', 'false') === 'true';

  const themeOptions = ['coral-navy', 'warm-earth', 'github-modern', 'ocean-teal', 'monochrome']
    .map((name) => `<option value="${name}"${name === theme ? ' selected' : ''}>${name}</option>`)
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
  .preview { display: grid; gap: 12px; align-content: start; }
  .preview.dark { background: #0d1117; border-color: #30363d; color: #e6edf3; }
  .profile-preview { border: 1px solid #d0d7de; border-radius: 6px; background: #fff; color: #1f2328; padding: 16px 24px 24px; }
  .preview.dark .profile-preview { border-color: #30363d; background: #0d1117; color: #e6edf3; }
  .profile-preview-heading { margin: 0 0 8px; font-size: 16px; line-height: 1.25; font-weight: 600; }
  .profile-preview-rule { margin: 0 0 16px; border: 0; border-top: 1px solid #d0d7de; }
  .preview.dark .profile-preview-rule { border-top-color: #30363d; }
  .profile-preview-cloud { display: grid; place-items: center; min-height: 220px; }
  .preview img { display: block; width: 100%; max-width: 100%; height: auto; border: 0; border-radius: 0; background: transparent; }
  pre { width: 100%; box-sizing: border-box; overflow: auto; background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 8px; padding: 10px; font-size: 12px; margin: 0; }
  .preview.dark pre { background: #161b22; border-color: #30363d; color: #e6edf3; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .field { display: grid; gap: 4px; font-size: 12px; font-weight: 600; }
  .field-head { display: flex; align-items: center; justify-content: space-between; }
  .field-head label { display: inline; }
  .field-head output { font-size: 12px; font-weight: 400; color: #57606a; }
  input[type="range"] { width: 100%; margin: 0; padding: 0; border: 0; background: transparent; accent-color: #0969da; }
  .field-hint { margin: 0; min-height: 16px; font-size: 12px; font-weight: 400; color: #57606a; }
  .field-hint.error { color: #cf222e; }
  .icon-btn { padding: 2px 9px; line-height: 1.4; background: #f6f8fa; color: #1f2328; border: 1px solid #d0d7de; }
  .skill-rows { display: grid; gap: 8px; }
  .skill-row { display: grid; grid-template-columns: 28px minmax(0, 1fr) 58px; gap: 6px; align-items: center; padding: 8px; border: 1px solid #eaeef2; border-radius: 8px; }
  .skill-row select { min-width: 0; padding: 6px 4px; }
  .asset-field { grid-column: 1 / -1; display: grid; grid-template-columns: 54px minmax(0, 1fr); gap: 6px; align-items: center; }
  .asset-field-text { grid-template-columns: 72px minmax(0, 1fr); }
  .text-asset-controls { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .asset-toggle { display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; }
  .asset-toggle input[type="checkbox"] { width: 14px; height: 14px; margin: 0; padding: 0; box-sizing: border-box; accent-color: #0969da; }
  .text-color { width: 14px; height: 14px; margin: 0; padding: 0; box-sizing: border-box; flex: none; border: 1px solid #d0d7de; border-radius: 3px; background: transparent; cursor: pointer; }
  .text-color:disabled { cursor: not-allowed; opacity: 0.5; }
  .text-color::-webkit-color-swatch-wrapper { padding: 0; }
  .text-color::-webkit-color-swatch { border: 0; border-radius: 2px; }
  .text-color::-moz-color-swatch { border: 0; border-radius: 2px; }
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
    <p style="font-size:13px;color:#57606a;margin:8px 0 14px">Choose parameters, then copy the snippet into your profile README.</p>
    <div class="fields">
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
      <div class="field">
        <div class="field-head">
          <label for="size">Size</label>
          <output id="size-value" for="size">${size} × ${sizeHeight}</output>
        </div>
        <input id="size" type="range" min="400" max="1200" step="10" value="${size}">
      </div>
      <div class="row">
        <div class="field">
          <div class="field-head">
            <label for="x">X position</label>
            <output id="x-value" for="x">${x}%</output>
          </div>
          <input id="x" type="range" min="-50" max="50" step="1" value="${x}" title="Horizontal position offset from center">
        </div>
        <div class="field">
          <div class="field-head">
            <label for="y">Y position</label>
            <output id="y-value" for="y">${y}%</output>
          </div>
          <input id="y" type="range" min="-50" max="50" step="1" value="${y}" title="Vertical position offset from center">
        </div>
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
  <section class="preview card${scheme === 'dark' ? ' dark' : ''}" id="preview">
    <div class="profile-preview" id="profile-preview" aria-label="Skill cloud embedded in a GitHub profile README">
      <h2 class="profile-preview-heading">Skills</h2>
      <hr class="profile-preview-rule">
      <div class="profile-preview-cloud">
        <img id="cloud" alt="Skill cloud preview">
      </div>
    </div>
    <pre id="snippet"></pre>
  </section>
</main>
<script>
(function () {
  var base = location.origin + '/api';
  var DEVICON_BASE = ${JSON.stringify(DEVICON_ICON_BASE_URL)};
  var DEVICON_ASSETS = ${jsonForScript(deviconClientData())};
  function autoModeActive() {
    return !!usernameInput.value.trim() && !skillsCustomized;
  }
  function build() {
    var params = new URLSearchParams();
    var auto = autoModeActive();
    params.set('mode', auto ? 'auto' : 'manual');
    if (auto) {
      params.set('username', usernameInput.value.trim());
    } else {
      var skills = collectSkills();
      if (skills) params.set('skills', skills);
    }
    var icons = collectAssets('icon');
    if (icons) params.set('icons', icons);
    var texts = collectAssets('text');
    if (texts) params.set('texts', texts);
    var textColors = collectTextColors();
    if (textColors) params.set('textColors', textColors);
    params.set('theme', document.getElementById('theme').value);
    params.set('scheme', document.getElementById('scheme').value);
    params.set('shape', document.getElementById('shape').value);
    params.set('size', document.getElementById('size').value);
    params.set('x', document.getElementById('x').value);
    params.set('y', document.getElementById('y').value);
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
  var topicsInput = document.getElementById('topics');
  var forksInput = document.getElementById('forks');
  var statusEl = document.getElementById('skills-status');
  var loadTimer = null;
  var loadSeq = 0;
  var loadedKey = '';
  var loadedSkills = null;
  var loadedUsername = '';
  var skillsCustomized = false;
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
  function defaultTextActive(row) {
    var toggle = row.querySelector('.text-toggle');
    var select = row.querySelector('.text-select');
    return !toggle.checked || (select.value || 'default') === 'default';
  }
  function collectTextColors() {
    var parts = [];
    skillsList.querySelectorAll('.skill-row').forEach(function (row) {
      var name = row.querySelector('.skill-name').value.trim();
      if (!name || !defaultTextActive(row)) return;
      var input = row.querySelector('.text-color');
      if (!input || input.getAttribute('data-customized') !== 'true') return;
      var color = (input.value || '').trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(color)) return;
      parts.push(name + ':' + color);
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
    var colorInput = row.querySelector('.text-color');
    if (colorInput) {
      colorInput.disabled = !defaultTextActive(row);
    }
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
  function markSkillsCustomized() {
    if (usernameInput.value.trim()) {
      skillsCustomized = true;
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
        textValue: row.querySelector('.text-select').value || 'default',
        textColorValue: row.querySelector('.text-color').value || '#1f2328',
        textColorCustomized: row.querySelector('.text-color').getAttribute('data-customized') === 'true'
      };
    });
    return state;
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
      var textColorInput = row.querySelector('.text-color');
      if (prior) {
        iconToggle.checked = !!prior.iconChecked;
        iconSelect.value = hasOption(iconSelect, prior.iconValue) ? prior.iconValue : 'default';
        textToggle.checked = !!prior.textChecked;
        textSelect.value = hasOption(textSelect, prior.textValue) ? prior.textValue : 'default';
        if (prior.textColorValue) textColorInput.value = prior.textColorValue;
        if (prior.textColorCustomized) {
          textColorInput.setAttribute('data-customized', 'true');
        }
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
    detected.sort(sortSkills);
    replaceSkillRows(detected);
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
        skillsCustomized = false;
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
        skillsCustomized = false;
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
      skillsCustomized = false;
      setStatus('', false);
      update();
      return;
    }
    setStatus('Loading skills from @' + username + '…', false);
    loadTimer = setTimeout(function () {
      loadTimer = null;
      loadUsernameSkills(true);
    }, delay);
  }
  function hasReadyInput() {
    if (autoModeActive()) return true;
    return !!collectSkills();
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
    var previewUrl = build();
    var lightParams = new URLSearchParams(new URL(previewUrl).search);
    lightParams.set('scheme', 'light');
    var light = base + '?' + lightParams.toString();
    var darkParams = new URLSearchParams(lightParams);
    darkParams.set('scheme', 'dark');
    var dark = base + '?' + darkParams.toString();
    img.src = previewUrl;
    snippet.textContent =
      '<picture>\\n' +
      '  <source media="(prefers-color-scheme: dark)" srcset="' + dark + '">\\n' +
      '  <source media="(prefers-color-scheme: light)" srcset="' + light + '">\\n' +
      '  <img alt="GitHub Skill Cloud" src="' + light + '" width="100%">\\n' +
      '</picture>';
  }
  document.querySelectorAll('input:not(.skill-name):not(.skill-level):not(.icon-toggle):not(.text-toggle):not(.text-color):not(#username):not(#topics):not(#forks), select:not(.skill-name):not(.skill-level):not(.icon-select):not(.text-select)').forEach(function (el) {
    el.addEventListener(el.type === 'number' || el.type === 'text' || el.tagName === 'INPUT' && !el.type ? 'input' : 'change', update);
  });
  usernameInput.addEventListener('input', function () {
    scheduleUsernameLoad(450);
  });
  usernameInput.addEventListener('change', function () {
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (!usernameInput.value.trim()) {
      scheduleUsernameLoad(0);
      return;
    }
    loadUsernameSkills(true);
  });
  function onSourceFilterChange() {
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (usernameInput.value.trim()) {
      skillsCustomized = false;
      loadUsernameSkills(true);
      return;
    }
    update();
  }
  topicsInput.addEventListener('change', onSourceFilterChange);
  forksInput.addEventListener('change', onSourceFilterChange);
  function updateRangeLabels() {
    var sizeInput = document.getElementById('size');
    var sizeOutput = document.getElementById('size-value');
    if (sizeInput && sizeOutput) {
      var size = Number(sizeInput.value);
      sizeOutput.textContent = size + ' × ' + (size / 2);
    }
    var xInput = document.getElementById('x');
    var xOutput = document.getElementById('x-value');
    if (xInput && xOutput) xOutput.textContent = (Number(xInput.value) || 0) + '%';
    var yInput = document.getElementById('y');
    var yOutput = document.getElementById('y-value');
    if (yInput && yOutput) yOutput.textContent = (Number(yInput.value) || 0) + '%';
  }
  ['size', 'x', 'y'].forEach(function (id) {
    var input = document.getElementById(id);
    if (input) input.addEventListener('input', updateRangeLabels);
  });
  // Do not update on the color input's input event: dragging a color picker fires it
  // continuously and would spam the API. Apply the final color on change instead.
  skillsList.addEventListener('change', function (event) {
    var target = event.target;
    var row = target.closest('.skill-row');
    if (row) {
      if (target.classList.contains('skill-name')) {
        syncRowAssets(row, true);
        markSkillsCustomized();
      } else if (target.classList.contains('skill-level')) {
        markSkillsCustomized();
      } else if (target.classList.contains('icon-toggle') || target.classList.contains('text-toggle')) {
        syncRowAssets(row, false);
      } else if (target.classList.contains('text-select')) {
        syncRowAssets(row, false);
      } else if (target.classList.contains('text-color')) {
        target.setAttribute('data-customized', 'true');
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
    markSkillsCustomized();
    update();
  });
  document.getElementById('add-skill').addEventListener('click', function () {
    markSkillsCustomized();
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
  updateRangeLabels();
  if (usernameInput.value.trim()) {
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
