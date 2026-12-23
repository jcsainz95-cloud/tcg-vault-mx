import { execFileSync } from 'child_process';
import { join } from 'path';

/**
 * GHSA-wp8c-jm64-5g84: la única `parse5` corregida (>=8.1.1) es SOLO ESM y nuestro `dist/` es CommonJS, así
 * que la pide con `require()`. Jest la transpila (`test/setup/esm-deps.transform.js`), o sea que no prueba
 * nada de eso: aquí el analizador de Limitless se compila a CommonJS y corre en un `node` a secas, que es
 * como corre en producción.
 */
describe('analizador de Limitless sobre parse5 solo ESM, en node sin jest', () => {
  it('carga con require(), usa parse5 >= 8.1.1 y el árbol HTML5 inserta `tbody`', () => {
    const script = `
      const { readFileSync } = require('fs');
      const { dirname, join } = require('path');
      const ts = require('typescript');
      const { compilerOptions } = ts.readConfigFile('tsconfig.json', ts.sys.readFile).config;
      const options = ts.convertCompilerOptionsFromJson(compilerOptions, '.').options;
      require.extensions['.ts'] = (m, file) =>
        m._compile(ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: options }).outputText, file);

      const dir = join(process.cwd(), 'src/modules/decks-meta');
      const parser = require(join(dir, 'limitless-html.parser.ts'));
      const { parseDom } = require(join(dir, 'limitless-dom.ts'));
      const entry = require.resolve('parse5', { paths: [dir] });
      const pkg = JSON.parse(readFileSync(join(dirname(entry), '..', 'package.json'), 'utf8'));
      const html = '<table class="data-table"><tr><td>1</td><td></td><td><a href="/decks/7">A &amp; B</a></td></tr></table>';
      process.stdout.write(JSON.stringify({
        version: pkg.version,
        type: pkg.type,
        tags: parseDom(html).all.map((el) => el.tag),
        rows: parser.parseDecksIndex(html).rows,
      }));
    `;
    const out = execFileSync(process.execPath, ['-e', script], { cwd: join(__dirname, '..'), encoding: 'utf8' });
    const { version, type, tags, rows } = JSON.parse(out) as {
      version: string;
      type: string;
      tags: string[];
      rows: { name: string }[];
    };

    const [major, minor, patch] = version.split('.').map(Number);
    expect(major * 1_000_000 + minor * 1_000 + patch).toBeGreaterThanOrEqual(8_001_001);
    expect(type).toBe('module');
    expect(tags).toEqual(['html', 'head', 'body', 'table', 'tbody', 'tr', 'td', 'td', 'td', 'a']);
    expect(rows[0].name).toBe('A & B');
  });
});
