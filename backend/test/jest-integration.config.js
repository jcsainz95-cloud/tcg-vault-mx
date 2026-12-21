/**
 * jest-integration.config.js — Config de la suite de INTEGRACIÓN/E2E (infra real).
 * Propiedad: backend. Separada del `jest.config.js` unitario para que `npm test`
 * (unit, sin infra) NO recoja estos specs y siga verde sin Postgres/Redis/MinIO.
 *
 * Ejecuta: `npm run test:integration` (corre migraciones + seed sintético antes).
 * Requiere: DATABASE_URL, REDIS_URL, S3_*, STRIPE_WEBHOOK_SECRET (ver BACKEND_NOTES).
 */
const esmDeps = require('./setup/esm-deps.transform');

module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '..',
  testRegex: 'test/integration/.*\\.e2e-spec\\.ts$',
  transform: {
    [esmDeps.pattern]: '<rootDir>/test/setup/esm-deps.transform.js',
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: 'tsconfig.json', isolatedModules: true, diagnostics: false }],
  },
  moduleNameMapper: {
    '^src/(.*)$': '<rootDir>/src/$1',
  },
  transformIgnorePatterns: [esmDeps.ignore],
  testEnvironment: 'node',
  // ⭐💰🔒 PS-99 (c) — la red a *.skydropx.com vetada en TODA la suite (API_CONTRACT §M4-SHIP.19.19.17).
  setupFiles: ['<rootDir>/test/setup/forbid-skydropx-network.ts'],
  setupFilesAfterEnv: ['<rootDir>/test/integration/setup.ts'],
  // Candado «la suite termina sola»: si al acabar queda un socket/servidor/timer vivo, lo lista y sale en
  // ROJO en vez de colgarse (CI cancelaba el job a las 6 h). Requiere el modo en banda de abajo.
  globalTeardown: '<rootDir>/test/integration/open-handles.teardown.ts',
  // Estado de DB compartido entre specs → serializa para evitar carreras.
  maxWorkers: 1,
  testTimeout: 30000,
};
