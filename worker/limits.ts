// Limits the Worker holds that the app's fields, a script or an edit's SQL hold too. No imports: the app's bundle and
// Node scripts load this file as it is.
export const maxName = 80
export const minPassword = 12
export const maxTitle = 200
// A label's or a project's name.
export const maxLabel = 40
export const maxDescription = 10_000
export const maxContent = 100_000
export const maxUrl = 2000
// Stored uppercase.
export const projectKey = /^[A-Z][A-Z0-9]{1,4}$/
