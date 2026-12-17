import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  formatZodError,
  loadConfigFile,
  mergeConfig,
  parseConfigText,
  parseOverride,
  parseSkillsDocument,
  skillsFileSchema,
} from '../src/config/schema.js';

const MINIMAL_YAML = `
skills:
  - name: TypeScript
    level: 10
  - name: Go
    level: 6
    category: language
`;

describe('config parsing', () => {
  it('applies all config defaults when config is omitted', () => {
    const doc = parseConfigText(MINIMAL_YAML, 'skills.yml');
    expect(doc.config).toEqual({
      theme: 'coral-navy',
      shape: 'rectangle',
      width: 840,
      height: 420,
      font: 'condensed',
      fill_gaps: true,
      output_mode: 'path',
    });
    expect(doc.skills).toEqual([
      { name: 'TypeScript', level: 10 },
      { name: 'Go', level: 6, category: 'language' },
    ]);
  });

  it('reads explicit config values and trims skill names', () => {
    const doc = parseConfigText(
      `
config:
  theme: ocean-teal
  shape: ellipse
  width: 1200
  height: 600
  font: mixed
  fill_gaps: false
  output_mode: text
skills:
  - name: "  TypeScript  "
    level: 9.0
    category: " language "
`,
      'skills.yml',
    );
    expect(doc.config).toEqual({
      theme: 'ocean-teal',
      shape: 'ellipse',
      width: 1200,
      height: 600,
      font: 'mixed',
      fill_gaps: false,
      output_mode: 'text',
    });
    expect(doc.skills[0]).toEqual({ name: 'TypeScript', level: 9, category: 'language' });
  });

  it('parses JSON configs too', () => {
    const doc = parseConfigText(
      JSON.stringify({ config: { theme: 'monochrome' }, skills: [{ name: 'Rust', level: 3 }] }),
      'skills.json',
    );
    expect(doc.config.theme).toBe('monochrome');
    expect(doc.skills[0]?.name).toBe('Rust');
  });

  it('rejects invalid levels, names, and unknown keys with the offending path', () => {
    const expectError = (yaml: string, ...fragments: string[]): void => {
      try {
        parseConfigText(yaml, 'skills.yml');
        throw new Error('expected parseConfigText to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        const message = (error as ConfigError).message;
        for (const fragment of fragments) expect(message).toContain(fragment);
      }
    };

    expectError('skills:\n  - name: TypeScript\n    level: 11\n', 'skills[0].level', '<=10');
    expectError('skills:\n  - name: Go\n    level: 0\n', 'skills[0].level', '>=1');
    expectError('skills:\n  - name: Go\n    level: 7.5\n', 'skills[0].level', 'expected int');
    expectError('skills:\n  - name: Go\n    level: "7"\n', 'skills[0].level', 'expected number');
    expectError('skills:\n  - name: Go\n', 'skills[0].level', 'missing required value');
    expectError('skills:\n  - name: ""\n    level: 5\n', 'skills[0].name');
    expectError(`skills:\n  - name: ${'x'.repeat(49)}\n    level: 5\n`, 'skills[0].name');
    expectError(
      'skills:\n  - name: Go\n    level: 5\n    levle: 6\n',
      'skills[0]',
      'unknown key: levle',
    );
  });

  it('rejects duplicate skill names (case-insensitive)', () => {
    expect(() =>
      parseConfigText(
        'skills:\n  - name: TypeScript\n    level: 10\n  - name: typescript\n    level: 8\n',
        'skills.yml',
      ),
    ).toThrow(
      /skills\[1\]\.name — duplicate skill name "typescript" \(already defined at skills\[0\]\)/,
    );
  });

  it('rejects bad config structure', () => {
    expect(() => parseConfigText('skills: []\n', 'skills.yml')).toThrow(/skills/);
    expect(() => parseConfigText('config:\n  theme: coral-navy\n', 'skills.yml')).toThrow(
      /skills — missing required value/,
    );
    expect(() =>
      parseConfigText(
        'skills:\n  - name: Go\n    level: 5\nconfig:\n  fill-gap: true\n',
        'skills.yml',
      ),
    ).toThrow(/config — unknown key: fill-gap/);
    expect(() =>
      parseConfigText('skills:\n  - name: Go\n    level: 5\nskillz: []\n', 'skills.yml'),
    ).toThrow(/\(root\) — unknown key: skillz/);
    expect(() =>
      parseConfigText(
        'config:\n  theme: neon\nskills:\n  - name: Go\n    level: 5\n',
        'skills.yml',
      ),
    ).toThrow(/config\.theme/);
    expect(() =>
      parseConfigText(
        'config:\n  shape: star\nskills:\n  - name: Go\n    level: 5\n',
        'skills.yml',
      ),
    ).toThrow(/config\.shape/);
    expect(() =>
      parseConfigText('config:\n  width: 50\nskills:\n  - name: Go\n    level: 5\n', 'skills.yml'),
    ).toThrow(/config\.width/);
    expect(() =>
      parseConfigText(
        'config:\n  width: 840.5\nskills:\n  - name: Go\n    level: 5\n',
        'skills.yml',
      ),
    ).toThrow(/expected int/);
  });

  it('reports YAML syntax errors with a line number and non-mapping files', () => {
    expect(() => parseConfigText('skills:\n  - name: [unclosed\n', 'bad.yml')).toThrow(
      /cannot parse bad\.yml: YAML syntax error \(line \d+, column \d+\)/,
    );
    expect(() => parseConfigText('- just\n- a list\n', 'list.yml')).toThrow(/must be a mapping/);
    expect(() => parseConfigText('', 'empty.yml')).toThrow(/must be a mapping/);
    expect(() => parseConfigText('{}', 'noext.txt')).toThrow(/unsupported config file/);
  });

  it('reports missing files clearly', () => {
    expect(() => loadConfigFile('/definitely/not/here/skills.yml')).toThrow(
      /config file not found: \/definitely\/not\/here\/skills\.yml/,
    );
  });

  it('loads the repository skills.yml example', () => {
    const doc = loadConfigFile(new URL('../skills.yml', import.meta.url).pathname);
    expect(doc.skills).toHaveLength(11);
    expect(doc.skills[0]).toEqual({ name: 'TypeScript', level: 10, category: 'language' });
    expect(doc.config.theme).toBe('coral-navy');
  });
});

describe('overrides', () => {
  it('parses valid overrides and rejects unknown/invalid ones', () => {
    expect(parseOverride({ theme: 'monochrome', fill_gaps: false })).toEqual({
      theme: 'monochrome',
      fill_gaps: false,
    });
    expect(() => parseOverride({ theme: 'neon' }, 'command line')).toThrow(
      /invalid configuration:\n  command line: theme/,
    );
    expect(() => parseOverride({ bogus: 1 })).toThrow(/unknown key: bogus/);
  });

  it('merges overrides onto a resolved config', () => {
    const doc = parseConfigText(MINIMAL_YAML, 'skills.yml');
    const merged = mergeConfig(doc.config, {
      theme: 'github-modern',
      shape: 'ellipse',
      output_mode: 'text',
    });
    expect(merged.theme).toBe('github-modern');
    expect(merged.shape).toBe('ellipse');
    expect(merged.output_mode).toBe('text');
    expect(merged.width).toBe(840); // untouched default preserved
    expect(doc.config.theme).toBe('coral-navy'); // input not mutated
  });

  it('formats Zod errors with dotted paths', () => {
    const parsed = skillsFileSchema.safeParse({ skills: [{ name: 'Go', level: 99 }] });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const formatted = formatZodError(parsed.error, 'skills.yml');
      expect(formatted).toContain('skills[0].level');
    }
    expect(() => parseSkillsDocument({})).toThrow(ConfigError);
  });
});
