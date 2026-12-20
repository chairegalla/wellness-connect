// Shared ESLint flat config for all workspaces.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

/** Accessibility rules for every screen of the app (app-platform spec: Accessibility). */
const without = (element, attribute) =>
  `JSXOpeningElement[name.name="${element}"]:not(:has(> JSXAttribute[name.name="${attribute}"]))`;
const ACCESSIBILITY = [
  {
    selector: [
      without('Pressable', 'accessibilityLabel'),
      without('TextInput', 'accessibilityLabel'),
      without('Switch', 'accessibilityLabel'),
    ].join(', '),
    message: 'Give it an accessibilityLabel, which screen readers read out.',
  },
  {
    selector: without('Pressable', 'accessibilityRole'),
    message: 'Give it an accessibilityRole, so that screen readers say what it is.',
  },
  {
    selector: 'JSXOpeningElement[name.name=/^Touchable/]',
    message: 'Use Pressable, or one of the components in src/components/ui.',
  },
  {
    selector: 'JSXAttribute[name.name=/^(allowFontScaling|maxFontSizeMultiplier|numberOfLines)$/]',
    message: 'Text has to grow with the font size of the phone, and may not be cut off.',
  },
  {
    selector: 'Literal[value=/^#[0-9a-f]{3,8}$/i]',
    message: 'Use the colors in src/lib/theme.ts, whose contrast is tested.',
  },
];

/** Health data may not stay on the phone unencrypted (docs/security.md, MASVS-STORAGE). */
const only = (name, where) => ({
  name,
  message: `Only ${where} may use it: see docs/security.md.`,
});
const SECURE_STORE = only('expo-secure-store', 'src/lib/secureStorage.ts');
const FILES = only('expo-file-system', 'src/lib/documents.ts and pickFile.ts');
const NEVER_STORED = {
  paths: [
    { name: 'zustand/middleware', message: 'Save with src/lib/secureStorage.ts, which encrypts.' },
  ],
  patterns: [
    {
      group: [
        '*async-storage*',
        '@tanstack/*persist*',
        'react-native-mmkv',
        'expo-sqlite*',
        'expo-file-system/*',
      ],
      message: 'It does not encrypt. Use src/lib/secureStorage.ts.',
    },
  ],
};
const storageRule = (...paths) => ({
  'no-restricted-imports': ['error', { ...NEVER_STORED, paths: [...NEVER_STORED.paths, ...paths] }],
});

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.expo/**',
      '**/android/**',
      '**/ios/**',
      'backend/src/generated/**',
      'openspec/**',
      '.claude/**',
      '.agents/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // NestJS dependency injection reads constructor types from decorator metadata at runtime.
    // These options stop consistent-type-imports from turning those imports into `import type`,
    // which would remove them from the compiled code and break injection.
    files: ['backend/**/*.ts'],
    languageOptions: {
      parserOptions: {
        emitDecoratorMetadata: true,
        experimentalDecorators: true,
      },
    },
  },
  {
    // A script for the browser, which is not compiled.
    files: ['backend/src/video/doctor-page/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: Object.fromEntries(
        (
          'AbortSignal clearTimeout document fetch history location sessionStorage setTimeout URL ' +
          'window'
        )
          .split(' ')
          .map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    files: ['mobile/src/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...ACCESSIBILITY] },
  },
  {
    files: ['mobile/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'mobile/src/testing/**'],
    rules: storageRule(SECURE_STORE, FILES),
  },
  {
    files: ['mobile/src/lib/secureStorage.ts', 'mobile/src/lib/device.ts'],
    rules: storageRule(FILES),
  },
  {
    files: ['mobile/src/lib/documents.ts', 'mobile/src/lib/pickFile.ts'],
    rules: storageRule(SECURE_STORE),
  },
  prettier,
);
