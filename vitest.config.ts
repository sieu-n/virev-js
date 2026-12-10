import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['tests/**/*.test.ts'],
		// vitest 4 excludes only node_modules and .git, and .cache holds scratch copies of repo trees (scripts/ci/vitest-exclude.test.mjs).
		exclude: [...configDefaults.exclude, '**/.cache/**'],
	},
});
