import type { ComponentProps, JSXElementConstructor } from 'react'

// A primitive's className only places it, so it takes a string, never a function of state.
// oxlint-disable-next-line typescript/no-explicit-any
export type Placed<T extends keyof React.JSX.IntrinsicElements | JSXElementConstructor<any>> = Omit<
  ComponentProps<T>,
  'className'
> & { className?: string }
