import { Check } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { trust } from '../content'

export function Trust() {
  return (
    <section id="trust" className="scroll-mt-24 py-20 sm:py-28">
      <Container>
        <Reveal className="max-w-[820px]">
          <h2 className="text-balance text-[32px] font-bold leading-[1.1] tracking-[-0.03em] sm:text-[44px]">{trust.title}</h2>
        </Reveal>

        <dl className="mt-12">
          {trust.items.map((item, i) => (
            <Reveal key={item.term} delay={Math.min(i, 3) * 0.04}>
              <div className="grid gap-2 border-t border-line-strong/60 py-6 sm:grid-cols-[220px_1fr] sm:gap-10">
                <dt className="text-[15px] font-semibold leading-relaxed text-fg">{item.term}</dt>
                <dd className="max-w-[720px] text-pretty text-[15px] leading-[1.7] text-fg/75">{item.body}</dd>
              </div>
            </Reveal>
          ))}
        </dl>

        <div className="mt-14 grid gap-4 md:grid-cols-2">
          <Reveal>
            <div className="depth relative h-full rounded-card bg-surface p-6 shadow-[0_1px_2px_rgb(56_44_26/0.05)]">
              <p className="text-[12px] uppercase tracking-[0.08em] text-faint">Monitored today</p>
              <h3 className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">Covered</h3>
              <ul className="mt-5 flex flex-col gap-3">
                {trust.coverage.covered.map((line) => (
                  <li key={line} className="flex items-start gap-3 text-[15px] leading-snug text-fg/85">
                    <span className="mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-[5px] bg-accent/12 text-accent">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>

          <Reveal delay={0.08}>
            <div className="depth relative h-full rounded-card bg-surface-2 p-6 [--depth-edge:var(--color-line)]">
              <h3 className="text-[22px] font-semibold tracking-[-0.02em] text-muted">Coming soon</h3>
              <ul className="mt-5 flex flex-col gap-3">
                {trust.coverage.coming.map((line) => (
                  <li key={line} className="flex items-start gap-3 text-[15px] leading-snug text-muted">
                    <span aria-hidden className="mt-1 grid size-4.5 shrink-0 place-items-center text-[13px] leading-none text-faint">
                      …
                    </span>
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>

        <Reveal className="mt-8">
          <ul className="flex flex-col gap-2 border-t border-line pt-6 text-[12.5px] leading-relaxed text-faint">
            {trust.coverage.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </Reveal>
      </Container>
    </section>
  )
}
