import { AnimatePresence, motion } from 'motion/react'
import { Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../components/Button'
import { Logo } from '../components/Logo'
import { nav } from '../content'
import { cx } from '../lib/cx'

export function Nav() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-[76px] w-full max-w-[1280px] items-center justify-between gap-6 px-5 sm:px-8">
        <Logo />

        <nav aria-label="Main" className="hidden items-center gap-7 md:flex">
          {nav.links.map((link) => (
            <a key={link.label} href={link.href} className="text-[15px] text-fg/80 transition-colors hover:text-fg">
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-5 md:flex">
          <Button href={nav.cta.href} className="h-11 px-5 text-[15px]">
            {nav.cta.label}
          </Button>
          <a href={nav.signIn.href} className="text-[15px] font-medium text-fg transition-colors hover:text-accent">
            {nav.signIn.label}
          </a>
        </div>

        <button
          type="button"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
          className="grid size-10 place-items-center rounded-control text-fg transition-colors hover:bg-surface-2 md:hidden"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            id="mobile-menu"
            key="sheet"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-line bg-surface md:hidden"
          >
            <nav aria-label="Mobile" className="px-5 py-4">
              <ul className="flex flex-col">
                {nav.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      onClick={() => setOpen(false)}
                      className="flex h-12 items-center text-[16px] text-fg transition-colors hover:text-accent"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-col gap-2 border-t border-line pt-4">
                <Button href={nav.cta.href} onClick={() => setOpen(false)} className="h-11 w-full">
                  {nav.cta.label}
                </Button>
                <Button variant="secondary" href={nav.signIn.href} onClick={() => setOpen(false)} className="h-11 w-full">
                  {nav.signIn.label}
                </Button>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
      <span className={cx('sr-only', open && 'hidden')} />
    </header>
  )
}
