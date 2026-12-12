// Code points, as SQLite's length() counts them: 😀 is one, not two UTF-16 units.
export const length = (text: string) => [...text].length

// Text with something to see: not only spaces, control characters and invisible ones such as U+200B.
export const visible = (text: string) => /[^\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text)
