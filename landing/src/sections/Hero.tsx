import { motion } from 'motion/react'
import { useState } from 'react'

import { Button } from '../components/Button'
import { Container } from '../components/Container'
import { DashboardMock } from '../components/DashboardMock'
import { hero } from '../content'
import { cx } from '../lib/cx'

const ease = [0.22, 1, 0.36, 1] as const

// The script word must stay inside its line, so the active line is split on it.
function HeadlineLine({ line }: { line: string }) {
  if (!line.includes(hero.scriptWord)) {
    return <>{line}</>
  }
  const [before, after] = line.split(hero.scriptWord)
  return (
    <>
      {before}
      <span className="script inline-block text-[1.08em] leading-[0.6]">{hero.scriptWord}</span>
      {after}
    </>
  )
}

export function Hero() {
  const [lang, setLang] = useState(hero.languages[0].code)
  const active = hero.languages.find((l) => l.code === lang) ?? hero.languages[0]

  return (
    <section className="relative overflow-hidden">
      <Container className="relative">
        <div className="mx-auto flex max-w-4xl flex-col items-center pt-16 pb-12 text-center sm:pt-20">
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease }}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] text-fg/80 shadow-[0_1px_2px_rgb(56_44_26/0.05)]"
          >
            <span className="round size-2 bg-accent" />
            {hero.badge}
          </motion.p>

          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.05, ease }}
            className="mt-8 text-balance text-[38px] font-bold leading-[1.08] tracking-[-0.035em] sm:text-[62px] sm:leading-[1.04] lg:text-[68px]"
          >
            {active.lines.map((line, i) => (
              <span key={`${active.code}-${i}`} className="block">
                <HeadlineLine line={line} />
              </span>
            ))}
          </motion.h1>

          <div
            role="group"
            aria-label="Show the headline in another language"
            className="mt-8 flex items-center gap-6 text-[14px]"
          >
            {hero.languages.map((language) => (
              <button
                key={language.code}
                type="button"
                aria-pressed={language.code === lang}
                onClick={() => setLang(language.code)}
                className={cx(
                  'relative pb-1.5 transition-colors',
                  language.code === lang ? 'font-medium text-fg' : 'text-muted hover:text-fg',
                )}
              >
                {language.code}
                {language.code === lang && (
                  <motion.span layoutId="lang-underline" className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-accent" />
                )}
              </button>
            ))}
          </div>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.15, ease }}
            className="mt-7 max-w-[620px] text-pretty text-[16px] leading-[1.65] text-muted sm:text-[17px]"
          >
            {hero.description}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.25, ease }}
            className="mt-9 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row"
          >
            <Button size="lg" href={hero.primary.href} className="w-full sm:w-[210px]">
              {hero.primary.label}
            </Button>
            <Button size="lg" variant="secondary" href={hero.secondary.href} className="w-full sm:w-[210px]">
              {hero.secondary.label}
            </Button>
          </motion.div>

          <p className="mt-5 max-w-md text-[13px] leading-relaxed text-faint">{hero.footnote}</p>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.3, ease }}
          className="relative mx-auto max-w-[1120px] pb-20 sm:pb-24"
        >
          <DashboardMock />
        </motion.div>
      </Container>
    </section>
  )
}
