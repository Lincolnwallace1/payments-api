/** @type {import('jest').Config} */
const aliases = {
  '^@config/(.*)$': '<rootDir>/src/config/$1',
  '^@common/(.*)$': '<rootDir>/src/common/$1',
  '^@assets/(.*)$': '<rootDir>/src/assets/$1',
  '^@modules/(.*)$': '<rootDir>/src/modules/$1',
  '^@errors/(.*)$': '<rootDir>/src/common/errors/$1',
  '^@docs/(.*)$': '<rootDir>/src/docs/$1',
  '^@/(.*)$': '<rootDir>/src/$1',
};

module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  moduleNameMapper: aliases,
  // inversify 8 e distribuido apenas como ESM: e transpilado para CommonJS pelo ts-jest
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tests/tsconfig.json', diagnostics: { ignoreCodes: [151002] } }],
  },
  transformIgnorePatterns: ['/node_modules/\\.pnpm/(?!(inversify|@inversifyjs)[^/]*/)'],
  setupFiles: ['<rootDir>/tests/helpers/setupEnv.ts'],
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.ts', '!src/**/docs/**', '!src/docs/**', '!src/config/migrations/**', '!src/scripts/**'],
};
