import { defineConfig, configDefaults } from 'vitest/config';

export default defineConfig({
  test: { exclude: [...configDefaults.exclude, '.worktrees/**', '**/node_modules/**', 'dist/**', 'client/dist/**'] },
});
