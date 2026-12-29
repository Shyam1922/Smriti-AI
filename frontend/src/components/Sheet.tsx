import { useId, useLayoutEffect, useRef } from 'react'
import { otherButton, Row, type IconName } from './ui'

type SheetProps = {
  title: string
  items: { icon: IconName; label: string; note: string; onPress: () => void }[]
  closeLabel: string
  onClose: () => void
}

/** A few choices over the screen the student is on. Escape and a press outside close it too. */
export function Sheet({ title, items, closeLabel, onClose }: SheetProps) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Escape does the same
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      className="bg-leaf text-bottle backdrop:bg-bottle/55 animate-rise mx-auto mt-auto mb-0 w-full max-w-xl rounded-t-3xl sm:my-auto sm:rounded-3xl"
    >
      <div className="flex flex-col gap-4 px-5 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        <ul className="divide-edge flex flex-col divide-y">
          {items.map(({ onPress, ...item }) => (
            <li key={item.label}>
              <Row
                {...item}
                onPress={() => {
                  // Closing first gives the focus back to the button that opened this.
                  dialog.current?.close()
                  onPress()
                }}
              />
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => dialog.current?.close()} className={otherButton}>
          {closeLabel}
        </button>
      </div>
    </dialog>
  )
}
