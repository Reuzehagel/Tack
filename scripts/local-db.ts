// The local copy's key under .cloudflare/state: any fixed value, but a new one starts an empty database. No imports:
// cloudflare.config.ts loads this file, and the Worker's typecheck, which has no Node, reads it.
export const LOCAL_DB = '16321210-59cf-438e-8e48-14ad343ca3ef'
