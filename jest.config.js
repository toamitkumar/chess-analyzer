module.exports = {
  globalSetup: '<rootDir>/tests/global-setup.js',
  globalTeardown: '<rootDir>/tests/global-setup.js',
  testEnvironment: 'node',
  collectCoverageFrom: [
    'src/**/*.js',
    '!jest.config.js',
    '!coverage/**'
  ],
  coverageReporters: ['text', 'lcov', 'html'],
  testMatch: ['**/tests/**/*.test.js'],
  verbose: true,
  setupFiles: ['<rootDir>/tests/own-database.js', '<rootDir>/tests/setup.js'],
  maxWorkers: 1 // Run tests serially to avoid database conflicts
};
