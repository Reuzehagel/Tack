// Code points, as SQLite's length() counts them: 😀 is one, not two UTF-16 units.
export const length = (text: string) => [...text].length

// Names that differ only in case, or in how an accent is encoded, fold to the same text; SQLite's NOCASE knows only ASCII.
export const fold = (text: string) => text.normalize('NFC').toLowerCase()

// Why the database would refuse this title or name, though JavaScript sees text in it: SQLite's length() stops at a NUL.
export const nulProblem = (field: 'title' | 'name', text: string | undefined) =>
  text?.startsWith('\0') ? `${field} can't start with a NUL character` : null

// Text with something to see: not only spaces, control characters and invisible ones such as U+200B.
export const visible = (text: string) => /[^\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text)

// A name as one line that reads in order: line breaks and other control characters turn into a space, and the marks that
// turn the text around them right to left (U+202E and its kind) go.
export const oneLine = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
