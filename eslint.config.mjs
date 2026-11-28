import config from '@iobroker/eslint-config';
import globals from 'globals';

export default [
    {
        ignores: ['build/**', 'admin/words.js', 'admin/custom/**', '.dev-server/**', '.dev/**'],
    },
    ...config,
    {
        // The code base has not been formatted with Prettier yet. Formatting is checked
        // with `npm run format` instead of failing the lint run (planned as its own commit).
        rules: {
            'prettier/prettier': 'off',
        },
    },
    {
        // The JS test files run under mocha. The TS tests get describe/it from @types/mocha,
        // plain JS needs the globals explicitly for no-undef.
        files: ['test/**/*.js'],
        languageOptions: {
            globals: { ...globals.mocha },
        },
    },
    {
        // Pure type declarations document themselves through comments on the single fields,
        // requiring JSDoc per property would only be noise here.
        files: ['**/*.d.ts'],
        rules: {
            'jsdoc/require-jsdoc': 'off',
        },
    },
    // {{eslint:repo-specific}} Repository specific overrides go below this line.
    {
        // Rules the existing code violates since the switch to @iobroker/eslint-config.
        // Downgraded to warnings so lint passes without touching the adapter code;
        // fixing them is planned for a later round.
        rules: {
            'jsdoc/tag-lines': 'warn',
            'no-case-declarations': 'warn',
            'prefer-const': 'warn',
            'prefer-template': 'warn',
            'quote-props': 'warn',
        },
    },
    {
        // Same for the TypeScript rules; limited to TS files because some need type information.
        files: ['**/*.ts', '**/*.tsx'],
        rules: {
            '@typescript-eslint/ban-ts-comment': 'warn',
            '@typescript-eslint/consistent-type-imports': 'warn',
            '@typescript-eslint/dot-notation': 'warn',
            '@typescript-eslint/explicit-function-return-type': 'warn',
            '@typescript-eslint/no-empty-object-type': 'warn',
            '@typescript-eslint/no-unnecessary-type-assertion': 'warn',
            '@typescript-eslint/no-unused-vars': 'warn',
            '@typescript-eslint/prefer-promise-reject-errors': 'warn',
        },
    },
];
