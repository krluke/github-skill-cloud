import {
  getDeviconAssets,
  iconChoices,
  PREVIEW_SKILL_NAMES,
  textChoices,
  type ImageChoice,
} from '../devicon.js';
import { escapeXml, normalizeHexColor } from '../util.js';

const DEFAULT_TEXT_COLOR = '#1f2328';

export interface PreviewSkillRow {
  name: string;
  level: string;
  /** Present (even as "default") when the Icon checkbox is enabled. */
  icon?: string;
  /** Present (even as "default") when the Text checkbox is enabled. */
  text?: string;
  /** Custom color for Default (font-rendered) text, when set in the URL. */
  textColor?: string;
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

function imageChoiceOptions(choices: readonly ImageChoice[], selectedValue = 'default'): string {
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

export function previewAssetSelections(raw: string): Map<string, string> {
  const selections = new Map<string, string>();
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.lastIndexOf(':');
    if (separator <= 0 || separator === trimmed.length - 1) continue;
    const name = trimmed.slice(0, separator).trim();
    const variant = trimmed
      .slice(separator + 1)
      .trim()
      .toLowerCase();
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

/** Parse prefilled custom default-text colors, tolerating malformed URL values. */
export function previewTextColorSelections(raw: string): Map<string, string> {
  const colors = new Map<string, string>();
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.lastIndexOf(':');
    if (separator <= 0 || separator === trimmed.length - 1) continue;
    const name = trimmed.slice(0, separator).trim();
    const color = normalizeHexColor(trimmed.slice(separator + 1));
    if (!name || !color) continue;
    const key = name.toLowerCase();
    if (!colors.has(key)) colors.set(key, color);
    const asset = getDeviconAssets(name);
    if (asset && !colors.has(asset.slug)) colors.set(asset.slug, color);
  }
  return colors;
}

/** Parse prefilled skills tolerantly so the playground can still load invalid URLs. */
export function previewSkillRows(
  raw: string,
  iconSelections: Map<string, string> = new Map(),
  textSelections: Map<string, string> = new Map(),
  textColorSelections: Map<string, string> = new Map(),
): PreviewSkillRow[] {
  const rows: PreviewSkillRow[] = [];
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.lastIndexOf(':');
    const name = (separator > 0 ? trimmed.slice(0, separator) : trimmed).trim();
    if (!name) continue;
    const levelText = separator > 0 ? trimmed.slice(separator + 1).trim() : '';
    const level =
      /^\d+$/.test(levelText) && Number(levelText) >= 1 && Number(levelText) <= 10
        ? levelText
        : '5';
    const icon = previewAssetFor(iconSelections, name);
    const text = previewAssetFor(textSelections, name);
    const textColor = previewAssetFor(textColorSelections, name);
    rows.push({
      name,
      level,
      ...(icon !== undefined ? { icon } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(textColor !== undefined ? { textColor } : {}),
    });
  }
  return rows;
}

export function previewSkillRowHtml(row: PreviewSkillRow): string {
  const iconChecked = row.icon !== undefined;
  const textChecked = row.text !== undefined;
  const defaultTextActive = !textChecked || (row.text ?? 'default') === 'default';
  const textColor = row.textColor ?? DEFAULT_TEXT_COLOR;
  const colorCustomized = row.textColor !== undefined;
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
    `<div class="asset-field asset-field-text">` +
    `<div class="text-asset-controls">` +
    `<label class="asset-toggle"><input class="text-toggle" type="checkbox"${textChecked ? ' checked' : ''}> Text</label>` +
    `<input class="text-color" type="color" value="${escapeXml(textColor)}" aria-label="Default text color" title="Default text color"${colorCustomized ? ' data-customized="true"' : ''}${defaultTextActive ? '' : ' disabled'}>` +
    `</div>` +
    `<select class="text-select asset-select" aria-label="Text image"${textChecked ? '' : ' disabled'}>` +
    `${imageChoiceOptions(textChoices(row.name), row.text)}</select>` +
    `</div>` +
    `</div>`
  );
}
