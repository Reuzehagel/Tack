// The emoji the reaction picker offers, with the names its search and screen readers use. The Worker accepts any
// single emoji on Unicode's recommended list, so a reaction made elsewhere still shows; it's named by the emoji itself.
export const reactionEmoji: [emoji: string, name: string][] = [
  ['👍', 'Thumbs up'],
  ['👎', 'Thumbs down'],
  ['❤️', 'Heart'],
  ['🎉', 'Party popper'],
  ['😄', 'Grinning face'],
  ['😂', 'Tears of joy'],
  ['😅', 'Sweat smile'],
  ['🤔', 'Thinking face'],
  ['😮', 'Surprised face'],
  ['😢', 'Crying face'],
  ['😬', 'Grimacing face'],
  ['🙏', 'Folded hands'],
  ['👏', 'Clapping hands'],
  ['🙌', 'Raised hands'],
  ['💪', 'Flexed biceps'],
  ['👀', 'Eyes'],
  ['🔥', 'Fire'],
  ['🚀', 'Rocket'],
  ['✅', 'Check mark'],
  ['❌', 'Cross mark'],
  ['⚠️', 'Warning'],
  ['💯', 'Hundred points'],
  ['✨', 'Sparkles'],
  ['💡', 'Light bulb'],
  ['🐛', 'Bug'],
  ['🎯', 'Bullseye'],
  ['⏳', 'Hourglass'],
  ['👋', 'Waving hand'],
  ['🤝', 'Handshake'],
  ['☕', 'Coffee'],
  ['🍕', 'Pizza'],
  ['🌱', 'Seedling'],
]

const names = new Map(reactionEmoji)
export const emojiName = (emoji: string) => names.get(emoji) ?? emoji
