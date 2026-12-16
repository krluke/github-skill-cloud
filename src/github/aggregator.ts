import type { CloudSkill } from '../core.js';

export interface RawLanguage {
  name: string;
  /** Total bytes reported by GitHub for this language in one repository. */
  size: number;
}

export interface RawRepo {
  name?: string;
  isFork?: boolean;
  languages: RawLanguage[];
  /** Lowercase repository topic names. */
  topics: string[];
}

export interface AggregateOptions {
  /** Include forked repositories in aggregation (default false). */
  includeForks?: boolean;
  /** Include repository topics alongside languages (default true). */
  includeTopics?: boolean;
  /** Lowercase language/topic names to drop. */
  exclude?: readonly string[];
  /** Manual skills merged over the auto-detected ones (hybrid mode). */
  manual?: readonly CloudSkill[];
}

export interface AggregatedSkill extends CloudSkill {
  category: 'language' | 'topic' | 'manual';
}

const MIN_LEVEL = 1;
const MAX_LEVEL = 10;
const MAX_AGGREGATED_SKILLS = 50;

interface Candidate {
  key: string;
  name: string;
  weight: number;
  category: 'language' | 'topic';
}

/** Weight for a language: logarithmic compression tames raw byte skew. */
export function languageWeight(bytes: number): number {
  return Math.log(1 + Math.max(0, bytes));
}

/**
 * Convert aggregated repository data into 1-10 proficiency levels.
 *
 * Languages use `ln(1 + totalBytes)`. Topics are scored by how many included
 * repositories carry them, then scaled into 35%-80% of the strongest language
 * weight so framework topics sit alongside mid-to-high languages instead of
 * dominating or vanishing. All scores are min-max normalized to [1, 10].
 */
export function aggregateRepos(repos: readonly RawRepo[], options: AggregateOptions = {}): AggregatedSkill[] {
  const includeForks = options.includeForks ?? false;
  const includeTopics = options.includeTopics ?? true;
  const exclude = new Set((options.exclude ?? []).map((name) => name.toLowerCase()));

  const languageBytes = new Map<string, { name: string; bytes: number }>();
  const topicCounts = new Map<string, number>();

  for (const repo of repos) {
    if (!includeForks && repo.isFork) continue;
    for (const language of repo.languages) {
      if (!language.name || !Number.isFinite(language.size) || language.size <= 0) continue;
      const key = language.name.toLowerCase();
      if (exclude.has(key)) continue;
      const entry = languageBytes.get(key);
      if (entry) entry.bytes += language.size;
      else languageBytes.set(key, { name: language.name, bytes: language.size });
    }
    if (includeTopics) {
      const seen = new Set<string>();
      for (const rawTopic of repo.topics) {
        const topic = rawTopic.trim().toLowerCase();
        if (!topic || seen.has(topic) || exclude.has(topic)) continue;
        seen.add(topic);
        topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
      }
    }
  }

  const candidates = new Map<string, Candidate>();

  for (const [key, { name, bytes }] of languageBytes) {
    candidates.set(key, { key, name, weight: languageWeight(bytes), category: 'language' });
  }

  if (includeTopics && topicCounts.size > 0) {
    const maxCount = Math.max(...topicCounts.values());
    const maxLanguage = Math.max(
      0,
      ...[...candidates.values()].map((candidate) => candidate.weight),
    );
    for (const [topic, count] of topicCounts) {
      const frequency = maxCount > 0 ? count / maxCount : 0;
      const weight =
        maxLanguage > 0
          ? maxLanguage * (0.35 + 0.45 * frequency)
          : Math.log(1 + count);
      const existing = candidates.get(topic);
      if (existing) {
        // A language and a topic can share a name (e.g. Python). Keep the
        // stronger signal but never emit duplicate skill names.
        if (weight > existing.weight) {
          candidates.set(topic, { key: topic, name: existing.name, weight, category: 'language' });
        }
      } else {
        candidates.set(topic, { key: topic, name: topic, weight, category: 'topic' });
      }
    }
  }

  const auto = scoreCandidates([...candidates.values()]);

  if (options.manual && options.manual.length > 0) {
    const merged = new Map<string, AggregatedSkill>();
    for (const skill of auto) merged.set(skill.name.toLowerCase(), skill);
    for (const skill of options.manual) {
      merged.set(skill.name.toLowerCase(), {
        name: skill.name,
        level: skill.level,
        category: 'manual',
      });
    }
    return sortSkills([...merged.values()]);
  }

  return auto;
}

function scoreCandidates(candidates: Candidate[]): AggregatedSkill[] {
  if (candidates.length === 0) return [];

  const weights = candidates.map((candidate) => candidate.weight);
  const max = Math.max(...weights);
  const min = Math.min(...weights);
  const span = max - min;

  const scored: AggregatedSkill[] = candidates.map((candidate) => {
    const normalized = span > 0 ? (candidate.weight - min) / span : 1;
    const rawLevel = MIN_LEVEL + (MAX_LEVEL - MIN_LEVEL) * normalized;
    const level = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(rawLevel)));
    return { name: candidate.name, level, category: candidate.category };
  });

  return sortSkills(scored);
}

function sortSkills(skills: AggregatedSkill[]): AggregatedSkill[] {
  return skills
    .sort((a, b) => {
      if (b.level !== a.level) return b.level - a.level;
      const byName = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
      return byName !== 0 ? byName : a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    })
    .slice(0, MAX_AGGREGATED_SKILLS);
}

/**
 * Hybrid merge of manual overrides onto auto-detected skills. Explicit skill
 * names replace matching auto entries (case-insensitive) and are injected at
 * their declared level otherwise.
 */
export function mergeHybridSkills(
  auto: readonly CloudSkill[],
  manual: readonly CloudSkill[],
): CloudSkill[] {
  const merged = new Map<string, CloudSkill>();
  for (const skill of auto) merged.set(skill.name.toLowerCase(), { ...skill });
  for (const skill of manual) merged.set(skill.name.toLowerCase(), { ...skill });
  return [...merged.values()].sort((a, b) => {
    if (b.level !== a.level) return b.level - a.level;
    return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  });
}
