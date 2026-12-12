import { Button } from '../components/Button'
import { Container } from '../components/Container'
import { Logo } from '../components/Logo'
import { footer } from '../content'

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface pb-10 pt-16">
      <Container>
        <div className="grid gap-10 md:grid-cols-[1.5fr_repeat(3,1fr)] md:gap-8">
          <div>
            <Logo />
            <p className="mt-4 max-w-[24ch] text-[15px] leading-relaxed text-muted">{footer.blurb}</p>
            <Button href={footer.cta.href} className="mt-6 h-11 px-5">
              {footer.cta.label}
            </Button>
          </div>
          {footer.columns.map((col) => (
            <div key={col.title}>
              <p className="text-[12px] uppercase tracking-[0.08em] text-faint">{col.title}</p>
              <ul className="mt-4 flex flex-col gap-2.5">
                {col.links.map((link) => (
                  <li key={link.label}>
                    <a href={link.href} className="text-[14px] leading-relaxed text-fg/75 transition-colors hover:text-accent">
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 border-t border-line pt-8">
          <p className="text-[14px] font-semibold">{footer.laws.title}</p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            {footer.laws.items.map((law) => (
              <div key={law.code} className="rounded-[8px] border border-line bg-bg px-3 py-2">
                <p className="text-[12px] font-semibold text-fg">{law.code}</p>
                <p className="text-[12px] text-muted">{law.name}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 max-w-[70ch] text-[12.5px] leading-relaxed text-faint">{footer.laws.note}</p>
        </div>

        <div className="mt-8 flex flex-col gap-4 border-t border-line pt-6 sm:flex-row sm:items-start sm:justify-between">
          <p className="max-w-[70ch] text-[12.5px] leading-relaxed text-faint">{footer.disclaimer}</p>
          <p className="shrink-0 text-[12.5px] text-faint">{footer.legal}</p>
        </div>
      </Container>
    </footer>
  )
}
