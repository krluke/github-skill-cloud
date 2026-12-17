import type { ParsedQuery } from '../config/query.js';
import type { CloudSkill } from '../core.js';
import {
  getDeviconAssets,
  resolveDeviconAssetRequest,
  type DeviconAssetMap,
  type DeviconAssetProvider,
  type LoadedDeviconAsset,
} from '../devicon.js';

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

export function applyQueryAssets(skills: readonly CloudSkill[], query: ParsedQuery): CloudSkill[] {
  if (!query.icons && !query.texts && !query.textColors) return [...skills];
  return skills.map((skill) => {
    const icon = selectionForSkill(query.icons, skill.name);
    const text = selectionForSkill(query.texts, skill.name);
    const textColor = selectionForSkill(query.textColors, skill.name);
    if (icon === undefined && text === undefined && textColor === undefined) return skill;
    return {
      ...skill,
      ...(icon !== undefined ? { icon } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(textColor !== undefined ? { textColor } : {}),
    };
  });
}

export async function loadDeviconAssets(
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
