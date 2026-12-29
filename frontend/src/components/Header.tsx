import { Icon, type IconName } from './ui'

export type Tab = 'home' | 'books' | 'settings'

const tabs: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: 'home', label: 'Home', icon: 'home' },
  { tab: 'books', label: 'My books', icon: 'books' },
  { tab: 'settings', label: 'Settings', icon: 'settings' },
]

type HeaderProps = {
  /** The main screen the student is on. Left out before the books are loaded. */
  tab?: Tab | undefined
  onTab?: ((tab: Tab) => void) | undefined
}

/** The name and the three main screens: at the top on a laptop, and below the thumb on a phone. */
export function Header({ tab, onTab }: HeaderProps) {
  return (
    <header className="flex min-h-18 items-center justify-between sm:mt-2 sm:mb-4">
      <h1 className="font-book text-3xl leading-normal">
        <span lang="hi" aria-hidden="true">
          स्मृति
        </span>
        <span className="sr-only">Smriti</span>
      </h1>
      {onTab && (
        <nav
          aria-label="Main"
          className="border-edge fixed inset-x-0 bottom-0 z-10 flex border-t bg-white px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:static sm:gap-1 sm:border-0 sm:bg-transparent sm:p-0"
        >
          {tabs.map(({ tab: name, label, icon }) => (
            <button
              key={name}
              type="button"
              onClick={() => onTab(name)}
              aria-current={name === tab ? 'page' : undefined}
              className="group text-soft aria-[current=page]:text-bottle sm:hover:bg-mist sm:aria-[current=page]:bg-petal flex min-h-14 flex-1 cursor-pointer flex-col items-center justify-center rounded-2xl text-sm font-medium whitespace-nowrap sm:min-h-12 sm:flex-none sm:flex-row sm:gap-2 sm:px-4 sm:text-base"
            >
              <span className="group-aria-[current=page]:bg-petal rounded-full px-4.5 py-0.5 sm:p-0">
                <Icon name={icon} />
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}
    </header>
  )
}
