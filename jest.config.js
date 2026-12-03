/** @type {import('jest').Config} */
const base = {
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@config/(.*)$': '<rootDir>/src/config/$1',
    '^@common/(.*)$': '<rootDir>/src/common/$1',
    '^@assets/(.*)$': '<rootDir>/src/assets/$1',
    '^@modules/(.*)$': '<rootDir>/src/modules/$1',
    '^@errors/(.*)$': '<rootDir>/src/common/errors/$1',
    '^@docs/(.*)$': '<rootDir>/src/docs/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // inversify 8 e distribuido apenas como ESM: e transpilado para CommonJS pelo ts-jest
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tests/tsconfig.json', diagnostics: { ignoreCodes: [151002] } }],
  },
  transformIgnorePatterns: ['/node_modules/\\.pnpm/(?!(inversify|@inversifyjs)[^/]*/)'],
  setupFiles: ['<rootDir>/tests/helpers/setupEnv.ts'],
  clearMocks: true,
};

module.exports = {
  collectCoverageFrom: ['src/**/*.ts', '!src/**/docs/**', '!src/docs/**', '!src/config/migrations/**', '!src/scripts/**'],
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/tests/unit/**/*.test.ts'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/tests/integration/**/*.test.ts'],
      // sobe Postgres e RabbitMQ descartaveis (testcontainers)
      globalSetup: '<rootDir>/tests/integration/globalSetup.ts',
      globalTeardown: '<rootDir>/tests/integration/globalTeardown.ts',
      testTimeout: 30000,
    },
    {
      ...base,
      displayName: 'sandbox',
      testMatch: ['<rootDir>/tests/e2e-sandbox/**/*.test.ts'],
      setupFiles: ['<rootDir>/tests/helpers/loadDotEnv.ts', '<rootDir>/tests/helpers/setupEnv.ts'],
      testTimeout: 30000,
    },
  ],
};
