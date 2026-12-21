import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { useLiveIssue } from './live'
import { createListeners } from './store'

// What an issue's page fetches for that issue alone (its activity, its pull requests), kept by issue number once
// loaded. failed: the toast's title when a load fails.
export function issueFeed<T>(fetchFeed: (number: number) => Promise<T>, failed: string) {
  const feeds = new Map<number, T>()
  const { notify, subscribe } = createListeners()

  const get = (number: number) => feeds.get(number)
  const set = (number: number, feed: T) => {
    feeds.set(number, feed)
    notify()
  }
  const load = async (number: number) => {
    try {
      set(number, await fetchFeed(number))
    } catch (error) {
      toast(failed, { description: (error as Error).message })
    }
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
