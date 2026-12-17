import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../src/cli-run.js';

const SKILLS_YML = fileURLToPath(new URL('../skills.yml', import.meta.url));

describe('skill-cloud CLI', () => {
  let tmp: string;
  let stdout: string;
  let stderr: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-cloud-cli-'));
    stdout = '';
    stderr = '';
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stdout += String(chunk);
      return true;
    }) as typeof process.stdout.write);
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderr += String(chunk);
      return true;
    }) as typeof process.stderr.write);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('writes light, dark, and preview files and reports a summary', () => {
    const code = run(['--config', SKILLS_YML, '--out-dir', tmp, '--preview']);
    expect(code).toBe(0);

    const light = fs.readFileSync(path.join(tmp, 'skill-cloud-light.svg'), 'utf8');
    const dark = fs.readFileSync(path.join(tmp, 'skill-cloud-dark.svg'), 'utf8');
    const preview = fs.readFileSync(path.join(tmp, 'preview.html'), 'utf8');

    expect(light).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(dark).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(light).not.toBe(dark);
    expect(preview).toContain('src="skill-cloud-light.svg"');
    expect(preview).toContain('src="skill-cloud-dark.svg"');
    expect(preview).toContain('background: #0d1117');

    expect(stderr).toContain(
      'skill-cloud: 11 skills · coral-navy · rectangle · condensed · path · seed 42',
    );
    expect(stderr).toContain('placed 11 primary +');
    expect(stderr).not.toContain('warning');
    expect(stdout).toBe('');
  });

  it('writes nothing and reports "unchanged" when the output is identical', () => {
    expect(run(['--config', SKILLS_YML, '--out-dir', tmp])).toBe(0);
    const first = fs.readFileSync(path.join(tmp, 'skill-cloud-light.svg'), 'utf8');
    expect(stderr).toContain('(written,');
    expect(stderr).not.toContain('unchanged');

    stderr = '';
    expect(run(['--config', SKILLS_YML, '--out-dir', tmp])).toBe(0);
    expect(stderr).toContain('(unchanged,');
    expect(stderr).not.toContain('(written,');
    expect(fs.readFileSync(path.join(tmp, 'skill-cloud-light.svg'), 'utf8')).toBe(first);
  });

  it('honours explicit --light / --dark output paths', () => {
    const lightPath = path.join(tmp, 'nested', 'custom-light.svg');
    const darkPath = path.join(tmp, 'custom-dark.svg');
    const code = run(['--config', SKILLS_YML, '--light', lightPath, '--dark', darkPath]);
    expect(code).toBe(0);
    expect(fs.existsSync(lightPath)).toBe(true);
    expect(fs.existsSync(darkPath)).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'skill-cloud-light.svg'))).toBe(false);
  });

  it('applies CLI overrides for theme, shape, font, mode, seed, and gap filling', () => {
    const code = run([
      '--config',
      SKILLS_YML,
      '--out-dir',
      tmp,
      '--theme',
      'monochrome',
      '--shape',
      'ellipse',
      '--font',
      'mixed',
      '--mode',
      'text',
      '--seed',
      '7',
      '--no-fill-gaps',
    ]);
    expect(code).toBe(0);
    expect(stderr).toContain('11 skills · monochrome · ellipse · mixed · text · seed 7');
    expect(stderr).toContain('placed 11 primary + 0 rescued');

    const light = fs.readFileSync(path.join(tmp, 'skill-cloud-light.svg'), 'utf8');
    expect(light).toContain('fill="#111827"');
    expect(light).toContain('<text ');
    expect(light).not.toContain('<path');
  });

  it('prints the light SVG to stdout with --stdout and writes no files', () => {
    const code = run(['--config', SKILLS_YML, '--out-dir', tmp, '--stdout']);
    expect(code).toBe(0);
    expect(stdout.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(stdout.trimEnd().endsWith('</svg>')).toBe(true);
    expect(stderr).toContain('skill-cloud: 11 skills');
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it('prints usage for --help', () => {
    const code = run(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('Usage: skill-cloud [options]');
    expect(stdout).toContain('--no-fill-gaps');
  });

  it('returns exit code 1 with a clear message for a missing config file', () => {
    const missing = path.join(tmp, 'nope.yml');
    const code = run(['--config', missing, '--out-dir', tmp]);
    expect(code).toBe(1);
    expect(stderr).toContain(`skill-cloud: config file not found: ${missing}`);
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it('returns exit code 1 for invalid config content', () => {
    const bad = path.join(tmp, 'bad.yml');
    fs.writeFileSync(bad, 'skills:\n  - name: Go\n    level: 42\n', 'utf8');
    const code = run(['--config', bad, '--out-dir', tmp]);
    expect(code).toBe(1);
    expect(stderr).toContain('skill-cloud: invalid configuration:');
    expect(stderr).toContain('skills[0].level');
  });

  it('returns exit code 1 for invalid CLI values', () => {
    expect(run(['--config', SKILLS_YML, '--theme', 'neon', '--out-dir', tmp])).toBe(1);
    expect(stderr).toContain('invalid configuration');
    expect(stderr).toContain('theme');

    stderr = '';
    expect(run(['--config', SKILLS_YML, '--seed', 'abc', '--out-dir', tmp])).toBe(1);
    expect(stderr).toContain('--seed must be an integer between 0 and 4294967295');

    stderr = '';
    expect(run(['--bogus'])).toBe(1);
    expect(stderr).toContain('--help');
  });
});
