/**
 * `parse5` 8 (override de package.json por GHSA-wp8c-jm64-5g84) y su `entities` anidado son SOLO ESM.
 * Node >=22.12 los carga con `require()` en ejecución real; jest 29 no, así que aquí se transpilan a
 * CommonJS. Lo usan los DOS jest.config (unitario e integración). Cubre únicamente `node_modules/parse5/`.
 */
const ts = require('typescript');

module.exports = {
  // Regex de `transform`: los .js del árbol de parse5 (incluye su entities anidado).
  pattern: '/node_modules/parse5/.+\\.js$',
  // Jest ignora node_modules al transformar, salvo este árbol.
  ignore: '^(?!.*/node_modules/parse5/).*/node_modules/',
  process(source, filename) {
    return {
      code: ts.transpileModule(source, {
        fileName: filename,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText,
    };
  },
};
