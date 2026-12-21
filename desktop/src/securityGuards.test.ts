import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The main process's source, not its tests: nothing in it may trust a
 * certificate Chromium refused. A sign-in page with a bad certificate is
 * stopped (windows.ts), never let through.
 */
const sources = readdirSync(__dirname, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts'))
  .map((name) => ({ name, text: readFileSync(join(__dirname, name), 'utf8') }));

/** How far from a `certificate-error` listener a trusting callback still counts as its answer. */
const NEAR = 40;

describe('certificate guard', () => {
  it('reads the source it guards', () => {
    expect(sources.map((s) => s.name)).toContain('windows.ts');
    expect(sources.some((s) => s.text.includes('certificate-error'))).toBe(true);
  });

  it('never answers a certificate error with callback(true)', () => {
    for (const { name, text } of sources) {
      const lines = text.split('\n');
      lines.forEach((line, index) => {
        if (!line.includes('certificate-error')) return;
        const nearby = lines.slice(Math.max(0, index - NEAR), index + NEAR + 1).join('\n');
        expect(/callback\s*\(\s*true\s*\)/.test(nearby), `${name}:${index + 1}`).toBe(false);
      });
    }
  });

  it('never installs its own certificate check or turns the checks off', () => {
    for (const { name, text } of sources) {
      expect(text.includes('setCertificateVerifyProc'), name).toBe(false);
      expect(text.includes('ignore-certificate-errors'), name).toBe(false);
    }
  });
});
