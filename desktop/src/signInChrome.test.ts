import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The bar's markup, read as text (the desktop package has no DOM to load it
 * in). F6 puts focus on a toolbar button; the toolbar's description is what
 * tells a screen reader which site the page is on.
 */
const html = readFileSync(join(__dirname, 'signInChrome.html'), 'utf8');
const script = readFileSync(join(__dirname, 'signInChrome.ts'), 'utf8');

/** The opening tag of the one element with this attribute and value. */
function tagWith(attribute: string, value: string): string {
  const tags = html.match(new RegExp(`<[a-z]+\\b[^>]*\\b${attribute}="${value}"[^>]*>`, 'g')) ?? [];
  expect(tags, `${attribute}="${value}"`).toHaveLength(1);
  return tags[0]!;
}

describe('the bar for a screen reader', () => {
  it('describes the toolbar by the address, so focus arriving there names the site', () => {
    const toolbar = tagWith('role', 'toolbar');
    const describedBy = /\baria-describedby="([^"]+)"/.exec(toolbar)?.[1];
    expect(describedBy).toBeTruthy();
    for (const id of describedBy!.split(/\s+/)) tagWith('id', id);

    // The described element holds the host and the words about it.
    const start = html.indexOf(tagWith('id', describedBy!.split(/\s+/)[0]!));
    const end = html.indexOf('</header>', start);
    const described = html.slice(start, end);
    for (const id of ['security', 'host', 'warning']) expect(described, id).toContain(`id="${id}"`);
  });

  it('makes no claim about the address in a tooltip', () => {
    expect(tagWith('id', 'address')).not.toMatch(/\btitle=/);
    expect(script).not.toMatch(/\baddress\.title\b|address\.setAttribute\(\s*['"]title/);
  });
});
