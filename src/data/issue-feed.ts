import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { useLiveIssue } from './live'
import { createListeners } from './store'

// What an issue's page fetches for that issue alone (its activity, its pull requests), kept by issue number once
// loaded. failed: the toast's title when a load fails.
export function issueFeed<T>(fetchFeed: (number: number) => Promise<T>, failed: string) {
  const feeds = new Map<number, T>()
  const { notify, subscribe } = createListeners()

  // The newest load on its way for each issue. Only its answer shows: an older one may predate what's on screen.
  const loading = new Map<number, symbol>()

  const get = (number: number) => feeds.get(number)
  const show = (number: number, feed: T) => {
    feeds.set(number, feed)
    notify()
  }
  const load = async (number: number) => {
    const turn = Symbol()
    loading.set(number, turn)
    const newest = () => loading.get(number) === turn
    try {
      const feed = await fetchFeed(number)
      if (newest()) show(number, feed)
    } catch (error) {
      if (newest()) toast(failed, { description: (error as Error).message })
    } finally {
      if (newest()) loading.delete(number)
    }
  }
  // Shows a change made here. A load already on its way was read before it, so it's asked for again.
  const set = (number: number, feed: T) => {
    show(number, feed)
    if (loading.has(number)) load(number)
  }
  const preload = (number: number) => {
    if (!feeds.has(number)) load(number)
  }

  // Loads again whenever `version` changes: pass the issue's updatedAt, so a saved change shows up. A comment, a review
  // or a check leaves updatedAt alone, so the server's push loads it too.
  // undefined until the first load finishes.
  function useFeed(number: number, version: string) {
    useEffect(() => {
      load(number)
    }, [number, version])
    useLiveIssue(number, load)
    return useSyncExternalStore(subscribe, () => get(number))
  }

  return { get, set, load, preload, useFeed }
}
