// Vitest setup: drops the variables git sets for its hooks (GIT_DIR, GIT_INDEX_FILE and the like). The pre-commit hook
// runs the tests with them, and with GIT_DIR set, a test's `git init` or `git commit` in a temporary folder acts on this
// repository instead: its config, its branch, its origin.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]
