module.exports = {
  root: true,
  extends: '@react-native',
  overrides: [
    {
      files: ['jest.setup.js', '__tests__/**/*', '**/*.test.ts', '**/*.test.tsx'],
      env: { jest: true },
    },
  ],
  rules: {
    // Pre-existing intentional unused bindings and deliberately pinned hook
    // dependency arrays are surfaced as warnings rather than blocking CI.
    '@typescript-eslint/no-unused-vars': [
      'warn',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
    ],
    'react-hooks/exhaustive-deps': 'warn',
  },
};
