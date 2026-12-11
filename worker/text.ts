// Characters as people count them: an emoji is one, not two UTF-16 units. SQLite's length() counts the same way.
export const length = (text: string) => [...text].length

// Text with something to see: not only spaces, control characters and invisible ones such as U+200B.
export const visible = (text: string) => /[^\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text)
