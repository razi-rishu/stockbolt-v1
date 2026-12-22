import js from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
  // Build output, other branches' checkouts and the generated types are not ours to lint.
  { ignores: ['dist', '.wrangler', 'node_modules', '.claude', 'android', 'review-landing', 'src/types/database.ts'] },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsparser,
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...tseslint.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      // Off: it only says how hot reload behaves while developing, and several
      // files deliberately keep a component next to its small helpers.
      'react-refresh/only-export-components': 'off',
      // TypeScript handles undefined references via the type checker; ESLint's
      // no-undef can't see ambient declarations in .d.ts files. Disable here
      // and rely on `npm run typecheck` for that class of error.
      'no-undef': 'off',
    },
    settings: {
      react: { version: 'detect' },
    },
  },
  prettier,
];
