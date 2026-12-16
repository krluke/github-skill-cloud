import { describe, expect, it } from 'vitest';
import {
  aggregateRepos,
  languageWeight,
  mergeHybridSkills,
  type RawRepo,
} from '../src/github/aggregator.js';

const repos: RawRepo[] = [
  {
    name: 'alpha',
    isFork: false,
    languages: [
      { name: 'TypeScript', size: 500_000 },
      { name: 'CSS', size: 20_000 },
    ],
    topics: ['react', 'nextjs', 'docker'],
  },
  {
    name: 'beta',
    isFork: false,
    languages: [
      { name: 'TypeScript', size: 300_000 },
      { name: 'Python', size: 100_000 },
    ],
    topics: ['react', 'docker', 'aws'],
  },
  {
    name: 'gamma',
    isFork: false,
    languages: [{ name: 'Go', size: 5_000 }],
    topics: ['react'],
  },
];

describe('aggregator scoring', () => {
  it('compresses language bytes logarithmically', () => {
    expect(languageWeight(0)).toBe(0);
    expect(languageWeight(999)).toBeCloseTo(Math.log(1000), 10);
    // One million extra bytes adds far less than linearly.
    expect(languageWeight(1_000_000) / languageWeight(1_000)).toBeLessThan(2.1);
  });

  it('min-max normalizes languages onto the 1-10 scale', () => {
    const skills = aggregateRepos(
      [
        {
          languages: [
            { name: 'TypeScript', size: 1_000_000 },
            { name: 'Rust', size: 1_000 },
          ],
          topics: [],
        },
      ],
      { includeTopics: false },
    );
    expect(skills.map((s) => [s.name, s.level])).toEqual([
      ['TypeScript', 10],
      ['Rust', 1],
    ]);
  });

  it('maps a single signal to the top level', () => {
    const skills = aggregateRepos(
      [{ languages: [{ name: 'Python', size: 12_345 }], topics: [] }],
      { includeTopics: false },
    );
    expect(skills).toEqual([{ name: 'Python', level: 10, category: 'language' }]);
  });

  it('merges languages across repositories before scoring', () => {
    const skills = aggregateRepos(repos, { includeTopics: false });
    const names = skills.map((s) => s.name);
    expect(names).toEqual(['TypeScript', 'Python', 'CSS', 'Go']);
    expect(skills[0]?.level).toBe(10);
    expect(skills[skills.length - 1]?.level).toBe(1);
    for (const skill of skills) {
      expect(skill.level).toBeGreaterThanOrEqual(1);
      expect(skill.level).toBeLessThanOrEqual(10);
      expect(Number.isInteger(skill.level)).toBe(true);
    }
  });

  it('weights topics by repository frequency alongside mid-to-high languages', () => {
    const skills = aggregateRepos(repos, { includeTopics: true });
    const ts = skills.find((s) => s.name === 'TypeScript')!;
    const react = skills.find((s) => s.name === 'react')!;
    const aws = skills.find((s) => s.name === 'aws')!;
    expect(react.category).toBe('topic');
    expect(aws.category).toBe('topic');
    expect(react.level).toBeGreaterThan(aws.level);
    expect(react.level).toBeLessThan(ts.level);
    expect(aws.level).toBeGreaterThanOrEqual(1);
    expect(skills.findIndex((s) => s.name === 'ts')).toBe(-1);
    // Topic order is deterministic: frequency then name.
    expect(skills.map((s) => s.name)).toEqual([
      'TypeScript',
      'Python',
      'react',
      'CSS',
      'docker',
      'Go',
      'aws',
      'nextjs',
    ]);
  });

  it('can omit topics', () => {
    const skills = aggregateRepos(repos, { includeTopics: false });
    expect(skills.some((s) => s.category === 'topic')).toBe(false);
  });

  it('filters languages and topics case-insensitively', () => {
    const skills = aggregateRepos(repos, { exclude: ['css', 'REACT', 'Docker'] });
    expect(skills.map((s) => s.name)).not.toContain('CSS');
    expect(skills.map((s) => s.name)).not.toContain('react');
    expect(skills.map((s) => s.name)).not.toContain('docker');
    expect(skills.map((s) => s.name)).toContain('TypeScript');
  });

  it('excludes forked repositories by default and includes them on request', () => {
    const withForks: RawRepo[] = [
      ...repos,
      {
        name: 'forked',
        isFork: true,
        languages: [{ name: 'Haskell', size: 9_000_000 }],
        topics: ['fp'],
      },
    ];
    const defaultSkills = aggregateRepos(withForks, { includeTopics: false });
    expect(defaultSkills.map((s) => s.name)).not.toContain('Haskell');

    const included = aggregateRepos(withForks, { includeForks: true, includeTopics: false });
    expect(included[0]).toMatchObject({ name: 'Haskell', level: 10 });
  });

  it('deduplicates a topic that shares a language name', () => {
    const skills = aggregateRepos(
      [
        {
          languages: [{ name: 'Python', size: 10_000 }],
          topics: ['python', 'fastapi'],
        },
      ],
      { includeTopics: true },
    );
    expect(skills.filter((s) => s.name.toLowerCase() === 'python')).toHaveLength(1);
    expect(skills.find((s) => s.name === 'Python')?.category).toBe('language');
  });

  it('handles topics-only repositories', () => {
    const skills = aggregateRepos([
      { languages: [], topics: ['docker', 'docker'] },
      { languages: [], topics: ['docker', 'react'] },
    ]);
    expect(skills.map((s) => [s.name, s.level])).toEqual([
      ['docker', 10],
      ['react', 1],
    ]);
  });

  it('returns an empty list for empty input', () => {
    expect(aggregateRepos([])).toEqual([]);
  });

  it('merges manual skills in hybrid mode, overriding matching names case-insensitively', () => {
    const skills = aggregateRepos(repos, {
      includeTopics: false,
      manual: [
        { name: 'typescript', level: 4 },
        { name: 'Rust', level: 9 },
      ],
    });
    expect(skills.find((s) => s.name === 'typescript')).toMatchObject({
      level: 4,
      category: 'manual',
    });
    expect(skills.filter((s) => s.name.toLowerCase() === 'typescript')).toHaveLength(1);
    expect(skills.find((s) => s.name === 'Rust')).toMatchObject({ level: 9, category: 'manual' });
    expect(skills.map((s) => s.name)).toContain('Python');
    expect(skills[0]?.level).toBeGreaterThanOrEqual(skills[1]!.level);
  });

  it('mergeHybridSkills is independent and deterministic', () => {
    const merged = mergeHybridSkills(
      [
        { name: 'A', level: 10 },
        { name: 'B', level: 5 },
      ],
      [{ name: 'b', level: 8 }],
    );
    expect(merged).toEqual([
      { name: 'A', level: 10 },
      { name: 'b', level: 8 },
    ]);
  });
});
