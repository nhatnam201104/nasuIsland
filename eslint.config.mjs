import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', '.tmp/**', 'node_modules/**', 'daemon/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.mts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports' },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        URL: 'readonly',
      },
    },
  },
  {
    files: ['extension/**/*.{ts,js,mjs}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['gi://Gtk', 'gi://Gtk*', 'gi://Adw', 'gi://Adw*', 'gi://Gdk', 'gi://Gdk*', 'gi://Gsk', 'gi://Gsk*'],
              message:
                'GNOME Shell extension code must never import GTK4/Adwaita/Gdk modules; those belong strictly in prefs/.',
            },
            {
              group: ['**/prefs', '**/prefs/**', '../prefs', '../prefs/**', '../../prefs', '../../prefs/**', '../../../prefs/**'],
              message:
                'extension/ must never import code from prefs/. Share types via protocol/ts/ instead.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['extension/src/**/*.{ts,js,mjs}'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'setTimeout',
          message:
            'Unmanaged setTimeout leaks across disable(). Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
        {
          name: 'setInterval',
          message:
            'Unmanaged setInterval leaks across disable(). Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
        {
          name: 'clearTimeout',
          message:
            'Unmanaged timer API is forbidden in extension/src/. Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
        {
          name: 'clearInterval',
          message:
            'Unmanaged timer API is forbidden in extension/src/. Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'globalThis',
          property: 'setTimeout',
          message:
            'Unmanaged setTimeout leaks across disable(). Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
        {
          object: 'globalThis',
          property: 'setInterval',
          message:
            'Unmanaged setInterval leaks across disable(). Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
        {
          object: 'window',
          property: 'setTimeout',
          message:
            'Unmanaged setTimeout leaks across disable(). Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
        {
          object: 'window',
          property: 'setInterval',
          message:
            'Unmanaged setInterval leaks across disable(). Use LifecycleScope from extension/src/core/lifecycle.ts.',
        },
      ],
    },
  },
  {
    files: ['prefs/**/*.{ts,js,mjs}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'gi://St',
                'gi://St*',
                'gi://Clutter',
                'gi://Clutter*',
                'gi://Meta',
                'gi://Meta*',
                'gi://Shell',
                'gi://Shell*',
                'gi://Mtk',
                'gi://Mtk*',
              ],
              message:
                'prefs/ runs in GTK4/Adwaita and must never import GNOME Shell/Clutter/St/Meta/Shell modules.',
            },
            {
              regex: '^resource:///org/gnome/shell/',
              caseSensitive: true,
              message:
                'prefs/ runs in GTK4/Adwaita and must never import GNOME Shell runtime resources (resource:///org/gnome/shell/**).',
            },
            {
              group: [
                '**/extension',
                '**/extension/**',
                '../extension',
                '../extension/**',
                '../../extension',
                '../../extension/**',
                '../../../extension/**',
              ],
              message:
                'prefs/ must never import code from extension/. Share types via protocol/ts/ instead.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['protocol/ts/**/*.{ts,js,mjs}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['gi://*', 'resource://*', '**/extension/**', '**/prefs/**'],
              message:
                'protocol/ts/ must remain pure platform-neutral TypeScript with zero GJS/GTK/Shell imports.',
            },
          ],
        },
      ],
    },
  },
);
