import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { otherButton, Row, type IconName } from './ui'

type FrameProps = {
  title: string
  closeLabel: string
  onClose: () => void
  /** The choices. Pressing a button closes the sheet first, which gives the focus back to the button that opened it. */
  children: ReactNode
}

/** Something to choose over the screen the student is on. Escape and a press outside close it too. */
export function SheetFrame({ title, closeLabel, onClose, children }: FrameProps) {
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
      onClickCapture={({ target, currentTarget }) => {
        if (target === currentTarget || (target instanceof Element && target.closest('button'))) currentTarget.close()
      }}
      className="bg-leaf text-bottle backdrop:bg-bottle/55 animate-rise mx-auto mt-auto mb-0 w-full max-w-xl rounded-t-3xl sm:my-auto sm:rounded-3xl"
    >
      <div className="flex flex-col gap-4 px-5 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        {children}
        <button type="button" className={otherButton}>
          {closeLabel}
        </button>
      </div>
    </dialog>
  )
}

type SheetProps = Omit<FrameProps, 'children'> & {
  items: { icon: IconName; label: string; note: string; onPress: () => void }[]
}

/** A few things to do, one below the other. */
export function Sheet({ items, ...frame }: SheetProps) {
  return (
    <SheetFrame {...frame}>
      <ul className="divide-edge flex flex-col divide-y">
        {items.map((item) => (
          <li key={item.label}>
            <Row {...item} />
          </li>
        ))}
      </ul>
    </SheetFrame>
  )
}
