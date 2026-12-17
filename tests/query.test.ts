import { describe, expect, it } from 'vitest';
import {
  QueryError,
  parseQuery,
  parseSkillsParam,
  searchParamsToObject,
} from '../src/config/query.js';

describe('API query parsing', () => {
  it('applies defaults', () => {
    expect(parseQuery({ mode: 'manual', skills: 'TypeScript:10,React:9' })).toEqual({
      mode: 'manual',
      username: undefined,
      skills: [
        { name: 'TypeScript', level: 10 },
        { name: 'React', level: 9 },
      ],
      theme: 'coral-navy',
      scheme: 'light',
      shape: 'rectangle',
      width: 840,
      height: 420,
      x: 0,
      y: 0,
      font: 'condensed',
      topics: true,
      forks: false,
      seed: 42,
    });
  });

  it('parses manual skills with whitespace and colons inside names', () => {
    expect(parseSkillsParam(' TypeScript : 10 , Next.js:8 , C:Sharp:6 ')).toEqual([
      { name: 'TypeScript', level: 10 },
      { name: 'Next.js', level: 8 },
      { name: 'C:Sharp', level: 6 },
    ]);
  });

  it('rejects malformed manual skill lists with every problem listed', () => {
    expect(() => parseSkillsParam('')).toThrow(QueryError);
    try {
      parseSkillsParam('React,Go:x,Docker:11,Rust:0,react:5,React:6');
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(QueryError);
      const message = (error as QueryError).message;
      expect(message).toContain('skills[0] "React" must use the Name:Level format');
      expect(message).toContain('skills[1] level "x" must be an integer from 1 to 10');
      expect(message).toContain('skills[2] level 11 must be between 1 and 10');
      expect(message).toContain('skills[3] level 0 must be between 1 and 10');
      expect(message).toContain('skills[5] duplicate skill name "React"');
      expect(message).not.toContain('skills[4] duplicate');
    }
  });

  it('caps manual skill count', () => {
    const skills = Array.from({ length: 51 }, (_, i) => `Skill${i}:5`).join(',');
    expect(() => parseSkillsParam(skills)).toThrow(/at most 50 entries/);
  });

  it('coerces numeric and boolean query parameters', () => {
    const query = parseQuery({
      mode: 'manual',
      skills: 'A:1',
      width: '600',
      height: '300',
      seed: '7',
      topics: 'false',
      forks: 'true',
      theme: 'github-modern',
      scheme: 'dark',
      shape: 'ellipse',
      font: 'mono',
      username: 'Alice',
    });
    expect(query.width).toBe(600);
    expect(query.height).toBe(300);
    expect(query.seed).toBe(7);
    expect(query.topics).toBe(false);
    expect(query.forks).toBe(true);
    expect(query.theme).toBe('github-modern');
    expect(query.scheme).toBe('dark');
    expect(query.shape).toBe('ellipse');
    expect(query.font).toBe('mono');
  });

  it('maps size to a fixed 2:1 canvas and parses x/y offsets', () => {
    const query = parseQuery({
      mode: 'manual',
      skills: 'React:9',
      size: '800',
      x: '10',
      y: '-20',
    });
    expect(query.width).toBe(800);
    expect(query.height).toBe(400);
    expect(query.x).toBe(10);
    expect(query.y).toBe(-20);

    // size takes precedence over legacy width/height when both are supplied.
    const overridden = parseQuery({
      mode: 'manual',
      skills: 'React:9',
      width: '600',
      height: '300',
      size: '1000',
    });
    expect(overridden.width).toBe(1000);
    expect(overridden.height).toBe(500);

    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', size: '399' })).toThrow(/size/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', size: '1201' })).toThrow(/size/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', x: '51' })).toThrow(/x/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', x: '-51' })).toThrow(/x/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', y: '51' })).toThrow(/y/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', y: '-51' })).toThrow(/y/);
  });

  it('normalizes usernames to lowercase and validates them', () => {
    const query = parseQuery({ mode: 'auto', username: 'Octo-Cat' });
    expect(query.username).toBe('octo-cat');
    expect(() => parseQuery({ mode: 'auto', username: '-bad' })).toThrow(
      /not a valid GitHub username/,
    );
    expect(() => parseQuery({ mode: 'auto', username: 'bad--name' })).toThrow(
      /not a valid GitHub username/,
    );
    expect(() => parseQuery({ mode: 'auto', username: 'bad_name' })).toThrow(
      /not a valid GitHub username/,
    );
    expect(() => parseQuery({ mode: 'auto', username: 'a'.repeat(40) })).toThrow(
      /not a valid GitHub username/,
    );
  });

  it('enforces mode requirements', () => {
    expect(() => parseQuery({ mode: 'auto' })).toThrow(/requires the "username" parameter/);
    expect(() => parseQuery({ mode: 'hybrid', username: 'alice' })).toThrow(
      /requires the "skills" parameter/,
    );
    expect(() => parseQuery({ mode: 'hybrid', skills: 'A:5' })).toThrow(
      /requires the "username" parameter/,
    );
    expect(() => parseQuery({ mode: 'manual' })).toThrow(/requires the "skills" parameter/);
  });

  it('enforces API canvas bounds and enum values', () => {
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', width: '399' })).toThrow(/width/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', width: '1201' })).toThrow(/width/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', width: '12.5' })).toThrow(/width/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', height: '199' })).toThrow(/height/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', height: '801' })).toThrow(/height/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', seed: '-1' })).toThrow(/seed/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', theme: 'neon' })).toThrow(/theme/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', scheme: 'sepia' })).toThrow(/scheme/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', shape: 'star' })).toThrow(/shape/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', font: 'comic' })).toThrow(/font/);
    expect(() => parseQuery({ mode: 'manual', skills: 'A:1', topics: 'maybe' })).toThrow(/topics/);
  });

  it('parses per-skill icon and text-image selections', () => {
    const query = parseQuery({
      mode: 'manual',
      skills: 'React:9,TypeScript:10,AWS:6',
      icons: 'React:original,TypeScript:plain,AWS:default',
      texts: 'React:original-wordmark,AWS:default',
    });
    expect(query.icons).toEqual({
      react: 'original',
      typescript: 'plain',
      aws: 'default',
    });
    expect(query.texts).toEqual({
      react: 'original-wordmark',
      aws: 'default',
    });
  });

  it('parses custom text colors and normalizes 3- or 6-digit hex values', () => {
    const query = parseQuery({
      mode: 'manual',
      skills: 'React:9,TypeScript:10',
      textColors: 'React:#FF0000,TypeScript:0a8',
    });
    expect(query.textColors).toEqual({
      react: '#ff0000',
      typescript: '#00aa88',
    });
  });

  it('rejects malformed custom text colors', () => {
    expect(() => parseQuery({ mode: 'manual', skills: 'React:9', textColors: 'React' })).toThrow(
      /Name:Color/,
    );
    expect(() =>
      parseQuery({ mode: 'manual', skills: 'React:9', textColors: 'React:#12' }),
    ).toThrow(/must be a hex color/);
    expect(() =>
      parseQuery({
        mode: 'manual',
        skills: 'React:9',
        textColors: 'React:#ff0000,react:#00ff00',
      }),
    ).toThrow(/duplicate skill name "react"/);
  });

  it('rejects unavailable or malformed asset selections', () => {
    expect(() => parseQuery({ mode: 'manual', skills: 'React:9', icons: 'React:line' })).toThrow(
      /has no icon variant "line"/,
    );
    expect(() =>
      parseQuery({
        mode: 'manual',
        skills: 'TypeScript:10',
        texts: 'TypeScript:original-wordmark',
      }),
    ).toThrow(/has no text image variant "original-wordmark"/);
    expect(() => parseQuery({ mode: 'manual', skills: 'React:9', icons: 'React' })).toThrow(
      /Name:Variant/,
    );
    expect(() =>
      parseQuery({ mode: 'manual', skills: 'React:9', icons: 'React:original,react:original' }),
    ).toThrow(/duplicate skill name "react"/);
    expect(() =>
      parseQuery({
        mode: 'manual',
        skills: 'React:9',
        texts: 'React:original-wordmark,Bad:wordmark',
      }),
    ).toThrow(/Bad/);
  });

  it('extracts query params with first-value-wins semantics', () => {
    const params = new URLSearchParams('theme=monochrome&theme=warm-earth&mode=manual');
    expect(searchParamsToObject(params)).toEqual({ theme: 'monochrome', mode: 'manual' });
  });
});
