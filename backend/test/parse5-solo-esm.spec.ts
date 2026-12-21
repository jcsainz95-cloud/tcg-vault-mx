import { execFileSync } from 'child_process';
import { join } from 'path';

/**
 * GHSA-wp8c-jm64-5g84: la única `parse5` corregida (>=8.1.1) es SOLO ESM y `cheerio` 1.0.0 la pide con
 * `require()`. Jest la transpila (`test/setup/esm-deps.transform.js`), así que aquí se comprueba con un
 * `node` a secas, que es como corre `dist/` en producción.
 */
describe('parse5 solo ESM bajo cheerio, en node sin jest', () => {
  it('cheerio (CommonJS) carga y analiza HTML con parse5 >= 8.1.1', () => {
    const script = `
      const { readFileSync } = require('fs');
      const { dirname, join } = require('path');
      const cheerioEntry = require.resolve('cheerio');
      const parse5Entry = require.resolve('parse5', { paths: [dirname(cheerioEntry)] });
      const version = JSON.parse(readFileSync(join(dirname(parse5Entry), '..', 'package.json'), 'utf8')).version;
      const $ = require(cheerioEntry).load('<table><tr><td>a &amp; b</td></tr></table>');
      process.stdout.write(JSON.stringify({ version, text: $('tbody td').text() }));
    `;
    const out = execFileSync(process.execPath, ['-e', script], { cwd: join(__dirname, '..'), encoding: 'utf8' });
    const { version, text } = JSON.parse(out) as { version: string; text: string };

    const [major, minor, patch] = version.split('.').map(Number);
    expect(major * 1_000_000 + minor * 1_000 + patch).toBeGreaterThanOrEqual(8_001_001);
    // `tbody` lo inserta el árbol HTML5 de parse5.
    expect(text).toBe('a & b');
  });
});
