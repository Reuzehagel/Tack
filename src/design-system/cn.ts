import { extendTailwindMerge } from 'tailwind-merge'

// tailwind-merge reads Tack's color, radius and shadow names on its own; the one custom scale it can't infer is the easing.
const merge = extendTailwindMerge({ extend: { theme: { ease: ['spring'] } } })

// Joins classes and lets a later class win over an earlier one for the same property, so a caller's p-0 beats a shared p-1.
export const cn = (...classes: (string | false | null | undefined)[]) => merge(classes.filter(Boolean).join(' '))
