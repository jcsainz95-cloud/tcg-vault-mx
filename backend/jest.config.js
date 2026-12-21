const esmDeps = require('./test/setup/esm-deps.transform');

module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  // La suite de integración (`*.e2e-spec.ts`, infra real) corre aparte con
  // test/jest-integration.config.js; se excluye del `npm test` unitario.
  testPathIgnorePatterns: ['/node_modules/', '/test/integration/'],
  transform: {
    [esmDeps.pattern]: '<rootDir>/test/setup/esm-deps.transform.js',
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: 'tsconfig.json', isolatedModules: true, diagnostics: false }],
  },
  collectCoverageFrom: ['src/**/*.(t|j)s'],
  coverageDirectory: './coverage',
  transformIgnorePatterns: [esmDeps.ignore],
  testEnvironment: 'node',
  // ⭐💰🔒 PS-99 (c) — la red a *.skydropx.com vetada en TODA la suite (API_CONTRACT §M4-SHIP.19.19.17).
  // ⛔ No se quita: `test/skydropx.no-real-purchase.spec.ts` lo exige aquí y en el de integración.
  setupFiles: ['<rootDir>/test/setup/forbid-skydropx-network.ts'],
  moduleNameMapper: {
    '^src/(.*)$': '<rootDir>/src/$1',
  },
};
