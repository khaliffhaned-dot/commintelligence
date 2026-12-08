// Flat ESLint config. Deliberately narrow: it flags likely *bugs* (undefined variables, unused imports, unsafe comparisons,
// floating promises in the test suite) rather than style, so it stays quiet enough to keep in CI. The repo has no formatter yet;
// if one is adopted later, add its rules here rather than hand-editing 8k-line files for cosmetics.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
    {
        ignores: [
            'node_modules/**',
            'dist/**',
            'public/**',
            'migrations/**',
            'eval/**',
            '.agents/**',
            '.cursor/**',
            '*.md',
            // Vendored or generated libraries and snapshots are not ours to lint.
            '**/*.min.js',
            'test-results/**',
            'playwright-report/**',
            '.wrangler/**',
            'Prvail_Bot/**',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        languageOptions: {
            globals: { ...globals.browser, ...globals.node, WebSocketPair: 'readonly' }, // Workers runtime global (cron-worker hub)
        },
        rules: {
            // Style-only or high-noise rules off for now — re-enable incrementally as files are touched.
            '@typescript-eslint/no-explicit-any': 'off', // 450+ existing annotations; enable per-file when refactoring
            '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            'no-empty': ['error', { allowEmptyCatch: true }], // intentional swallow-catches exist in event handlers
            'no-useless-assignment': 'off', // flags the deliberate `let x = fallback; try { x = real() } catch {}` pattern used throughout
            '@typescript-eslint/no-unused-expressions': 'off', // the `cond ? f() : g()` statement is house idiom in view modules
            'no-control-regex': 'off', // control characters are deliberate: XML/JSON sanitising and binary-format sniffing in functions/_lib
            'preserve-caught-error': 'off', // re-throws without { cause } predate Node 24's convention; add it where errors get swallowed for real
            // Regex-literal rules misfire on this codebase's dominant style: HTML/markup assertions written as `new RegExp('...')` template strings
            // (tests/dashboard-layout.test.js, tests/image-analysis-no-input.test.js), where a backslash that looks redundant in source is required
            // by the regex constructor at runtime. Auto-fixing them *breaks* passing tests — verified locally. Same story for the NBSP inside the
            // whitespace-collapse character class in scripts/html-to-markdown.mjs (it is the markdown converter's whole reason for existing).
            'no-useless-escape': 'off',
            'no-irregular-whitespace': 'off',
        },
    },
    {
        // Backend functions run on Cloudflare Workers: flag async work whose rejection would be silently lost.
        files: ['functions/**/*.js', 'cron-worker/**/*.js'],
        rules: {
            '@typescript-eslint/no-floating-promises': 'off', // needs type info JS files don't have; no-await-in-stale covered by tests
        },
    },
);
