// Vitest setup: drops the "<property> reach {…}" lines @tanstack/oracles writes straight to stdout for every passing
// property, over a thousand a run, so `pnpm check` shows its result. A failing property still throws its
// counterexample. Under `pnpm oracles` test output goes to the run's test-output.log, which nothing parses.
const write = process.stdout.write.bind(process.stdout) as (...args: unknown[]) => boolean
process.stdout.write = ((chunk: unknown, ...rest: unknown[]) =>
  typeof chunk === 'string' && / reach \{.*\}\n$/.test(chunk) ? true : write(chunk, ...rest)) as typeof process.stdout.write
