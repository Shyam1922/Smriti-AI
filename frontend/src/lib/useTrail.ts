import { useEffect, useRef, useState } from 'react'

type Step<Screen> = { screen: Screen; key: string }

/** The screens the student came through, each of them once. The first one is the home screen.
 *
 *  Each new screen also gets an entry in the browser's history, so the Back button of a
 *  phone goes back inside Smriti and doesn't leave it. An entry whose screen is no longer
 *  part of the trail is skipped. */
export function useTrail<Screen extends string>(home: Screen, isBusy: () => boolean, onMove: () => void) {
  const newStep = (screen: Screen): Step<Screen> => ({ screen, key: crypto.randomUUID() })
  const [first] = useState(() => newStep(home))
  const [trail, setTrail] = useState([first])
  /** The same trail for actions that move twice before the next drawing. */
  const latest = useRef(trail)
  const top = () => latest.current.at(-1) ?? first

  const move = (next: Step<Screen>[], isNew: boolean) => {
    latest.current = next
    onMove()
    setTrail(next)
    if (isNew) window.history.pushState({ smriti: top().key }, '')
    else window.history.replaceState({ smriti: top().key }, '')
  }

  useEffect(() => {
    // Every screen starts at its top, also after going back.
    window.history.scrollRestoration = 'manual'
    window.history.replaceState({ smriti: first.key }, '')
  }, [first])

  useEffect(() => {
    const onHistory = ({ state }: PopStateEvent) => {
      const key: unknown = state && typeof state === 'object' && 'smriti' in state ? state.smriti : null
      const index = latest.current.findIndex((step) => step.key === key)
      if (key === top().key) return
      // The student has to wait here, so the browser's step back is undone.
      if (isBusy()) return window.history.pushState({ smriti: top().key }, '')
      if (index < 0) return window.history.back()
      latest.current = latest.current.slice(0, index + 1)
      onMove()
      setTrail(latest.current)
    }
    window.addEventListener('popstate', onHistory)
    return () => window.removeEventListener('popstate', onHistory)
  })

  return {
    screen: trail.at(-1)?.screen ?? home,
    /** Opens a screen. Back then leads here, except past the screens in `without`. */
    go(screen: Screen, without: Screen[] = []) {
      const current = top()
      const kept = latest.current.filter((step) => step.screen !== screen && !without.includes(step.screen))
      move([...kept, newStep(screen)], kept.at(-1) === current)
    },

    /** Goes one screen back. */
    back() {
      const kept = latest.current.slice(0, -1)
      // A key of its own, because the browser still has an entry for this step further back.
      move([...kept.slice(0, -1), newStep(kept.at(-1)?.screen ?? home)], false)
    },

    goHome: () => move([newStep(home)], false),

    /** Opens a main screen, one step from the home screen wherever the student was. */
    goToTab(screen: Screen) {
      const [start = first] = latest.current
      move([start, newStep(screen)], latest.current.length === 1)
    },
  }
}
