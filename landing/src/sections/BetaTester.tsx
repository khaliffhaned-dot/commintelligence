import { useEffect, useState } from 'react'

import { Container } from '../components/Container'
import { EarlyAccessForm } from '../components/EarlyAccessForm'
import { Reveal } from '../components/Reveal'
import { beta } from '../content'

export function BetaTester() {
  const [withInvite, setWithInvite] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('invite'),
  )

  useEffect(() => {
    const sync = () => setWithInvite(new URLSearchParams(window.location.search).has('invite'))
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  const openInvite = () => {
    setWithInvite(true)
    const url = new URL(window.location.href)
    url.searchParams.set('invite', '1')
    url.hash = 'beta'
    window.history.replaceState(null, '', url.toString())
    requestAnimationFrame(() => {
      document.getElementById('ea-invite')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  return (
    <section id="beta" className="scroll-mt-24 bg-band py-20 sm:py-28">
      <Container>
        <Reveal className="mx-auto max-w-[900px]">
          <div className="depth relative rounded-card bg-surface p-8 shadow-glow sm:p-12">
            <p className="text-[12px] uppercase tracking-[0.08em] text-faint">{beta.kicker}</p>
            <h2 className="mt-3 max-w-md text-balance text-[30px] font-bold leading-[1.1] tracking-[-0.03em] sm:text-[38px]">
              {beta.title}
            </h2>
            <p className="mt-5 max-w-[46ch] text-pretty text-[15.5px] leading-[1.7] text-fg/75">{beta.intro}</p>

            <ul className="mt-6 flex max-w-[52ch] flex-col gap-3.5">
              {beta.points.map((point) => (
                <li key={point.label} className="text-[15px] leading-[1.7] text-fg/75">
                  <span className="font-semibold text-fg">{point.label}</span> {point.body}
                </li>
              ))}
            </ul>

            <p className="mt-7 text-[14px] text-muted">
              {beta.contact.lead}{' '}
              <a href={`mailto:${beta.contact.email}`} className="font-medium text-fg underline underline-offset-4 hover:text-accent">
                {beta.contact.email}
              </a>{' '}
              or{' '}
              <a href={`tel:${beta.contact.phone.replace(/[^+\d]/g, '')}`} className="font-medium text-fg underline underline-offset-4 hover:text-accent">
                {beta.contact.phone}
              </a>
            </p>

            <EarlyAccessForm withInvite={withInvite} />

            <p className="mt-6 text-[14px] text-muted">
              {beta.invite.prompt}{' '}
              <button
                type="button"
                onClick={openInvite}
                className="font-medium text-fg underline underline-offset-4 hover:text-accent"
              >
                {beta.invite.label}
              </button>
            </p>
          </div>
        </Reveal>
      </Container>
    </section>
  )
}
