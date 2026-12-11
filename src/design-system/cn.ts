// shortcut: joins classes without resolving conflicts (no tailwind-merge); primitives leave placement classes to the caller so none arise.
export const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ')
