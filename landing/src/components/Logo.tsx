import { brand } from '../content'
import { cx } from '../lib/cx'

// Two interlocking strokes, in the teal of the product mark.
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 46 28" aria-hidden className={cx('h-7 w-auto shrink-0', className)} fill="none">
      <path d="M22 5A10 10 0 1 0 22 23" stroke="#2f8f6f" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M19 23 28.5 4.5 38 23" stroke="#0e6b62" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <a
      href="#"
      className={cx('inline-flex items-center gap-3 text-[23px] font-semibold leading-none tracking-[-0.02em] text-fg', className)}
      aria-label="PRVAIL home"
    >
      <LogoMark />
      <span>
        PRV<span className="text-[0.92em]">Ai</span>L
      </span>
      <span className="sr-only">{brand.tagline}</span>
    </a>
  )
}
