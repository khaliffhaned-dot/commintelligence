import { motion } from 'motion/react'
import { AlertTriangle, ArrowRight, BarChart3, List, Sparkles, TrendingUp } from 'lucide-react'

import { LogoMark } from './Logo'
import { cx } from '../lib/cx'

// A still of The Executive Briefing: four measures, a stability banner, the
// AI summary and the topic list. Every card states what it counts, because
// the product promises a source behind each line.

const measures = [
  {
    label: 'Net sentiment, last 7 days',
    value: '0',
    caption: 'Positive minus negative, across 10 tagged articles',
    icon: TrendingUp,
    note: { tone: 'note', title: 'Note', body: 'Tone rests on very few articles' },
    link: 'See the tagged coverage',
  },
  {
    label: 'Articles in the last 24 hours',
    value: '10',
    caption: 'Comparison starts after 2 days of data',
    icon: List,
    note: { tone: 'note', title: 'Note', body: 'The numbers may be out of date' },
    link: 'See the newest coverage',
  },
  {
    label: 'Negative share',
    value: '20%',
    caption: '2 of 10 tagged articles',
    icon: AlertTriangle,
    note: { tone: 'watch', title: 'Watch', body: 'Review 2 negative stories' },
    link: 'See the negative coverage',
  },
  {
    label: 'Top sector',
    value: 'Banking & Finance',
    caption: '3 tagged articles',
    icon: BarChart3,
    list: [
      ['Banking & Finance', '30%'],
      ['Public Services', '20%'],
      ['Economy', '10%'],
    ],
    link: 'See Banking & Finance coverage',
  },
] as const

export function DashboardMock() {
  return (
    <div className="depth relative w-full overflow-hidden rounded-window bg-surface text-left shadow-glow">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
        <div className="flex items-center gap-2.5">
          <LogoMark className="h-4" />
          <span className="text-[13px] font-semibold">Executive Briefing</span>
          <span className="hidden text-[12px] text-faint sm:inline">Demo client · last 7 days</span>
        </div>
        <span className="rounded-[6px] border border-line bg-surface-2 px-2 py-1 text-[11px] text-muted">Snapshot</span>
      </div>

      <div className="px-4 pt-4 sm:px-5">
        <div className="flex flex-col gap-2 rounded-[10px] border border-line border-l-[3px] border-l-fg/25 bg-surface px-4 py-3 text-[12px] sm:flex-row sm:items-center sm:gap-3">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-[5px] bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
            <span className="round size-1.5 bg-muted" />
            STABLE
          </span>
          <p className="text-muted">
            Coverage is balanced (net sentiment 0 across 10 tagged articles in the last 7 days). 10 articles in the last 24 hours.
          </p>
        </div>
      </div>

      <div className="grid gap-3 p-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
        {measures.map((m, i) => (
          <motion.article
            key={m.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 + i * 0.08, duration: 0.5 }}
            className="depth relative flex flex-col rounded-[12px] bg-surface p-4 shadow-[0_1px_2px_rgb(56_44_26/0.05)]"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[12px] leading-snug text-muted">{m.label}</p>
              <m.icon className="size-3.5 shrink-0 text-faint" />
            </div>
            <p className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.02em]">
              {m.value === 'Banking & Finance' ? <span className="text-[19px]">Banking &amp; Finance</span> : m.value}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-faint">{m.caption}</p>

            {'list' in m && m.list && (
              <ul className="mt-3 space-y-1.5 border-t border-line pt-2.5">
                {m.list.map(([name, pct]) => (
                  <li key={name} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-muted">{name}</span>
                    <span className="tabular-nums text-faint">{pct}</span>
                  </li>
                ))}
              </ul>
            )}

            {m.label === 'Net sentiment, last 7 days' && (
              <div className="mt-3 space-y-1.5">
                <div className="flex h-2 overflow-hidden rounded-[3px]">
                  <span className="h-full w-[20%] bg-accent" />
                  <span className="h-full w-[60%] bg-[#c9c3b6]" />
                  <span className="h-full w-[20%] bg-accent-3" />
                </div>
                <div className="flex justify-between text-[10px] text-faint">
                  <span>20%</span>
                  <span>60%</span>
                  <span>20%</span>
                </div>
              </div>
            )}

            {'note' in m && m.note && (
              <div
                className={cx(
                  'mt-3 flex items-start gap-2 rounded-[8px] border px-2.5 py-2 text-[11px] leading-snug',
                  m.note.tone === 'watch'
                    ? 'border-[#ecd6a8] bg-[#fdf4e2] text-[#7a5210]'
                    : 'border-[#cfe0e8] bg-[#eef6f9] text-[#265b70]',
                )}
              >
                <span className="mt-0.5 shrink-0 text-[9px] font-semibold uppercase tracking-wide">{m.note.title}</span>
                <span>{m.note.body}</span>
                <ArrowRight className="ml-auto mt-0.5 size-3 shrink-0" />
              </div>
            )}

            <p className="mt-auto pt-3 text-[11px] font-medium text-warm">
              {m.link} <span aria-hidden>→</span>
            </p>
          </motion.article>
        ))}
      </div>

      <div className="grid gap-3 px-4 pb-5 sm:grid-cols-2 sm:px-5">
        <div className="depth relative rounded-[12px] bg-surface p-4 shadow-[0_1px_2px_rgb(56_44_26/0.05)]">
          <div className="flex items-center gap-2">
            <p className="text-[12px] font-medium">AI summary of the day</p>
            <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#efe9fb] px-1.5 py-0.5 text-[10px] font-medium text-[#5b3ba8]">
              <Sparkles className="size-2.5" /> AI estimate
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Written by an AI model from the stored headlines. Check the sources before acting.
          </p>
          <p className="mt-2 text-[12px] leading-relaxed">Sample summary from the harness.</p>
          <p className="mt-2 text-[11px] text-muted">
            <span className="font-medium text-fg">Suggested next step:</span> Check the source before acting.
          </p>
        </div>
        <div className="depth relative rounded-[12px] bg-surface p-4 shadow-[0_1px_2px_rgb(56_44_26/0.05)]">
          <div className="flex items-center gap-2">
            <p className="text-[12px] font-medium">Topics &amp; entities</p>
            <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#e6f2ec] px-1.5 py-0.5 text-[10px] font-medium text-[#2c6b4f]">
              ✓ Source-linked
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            The words and names in the last 24 hours of headlines. Bigger means more headlines; choose one to search the coverage.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[
              ['Banking', 'text-[13px]'],
              ['Kuala Kangsar', 'text-[12px]'],
              ['Sarawak', 'text-[12px]'],
              ['DAP', 'text-[11px]'],
              ['FWD', 'text-[11px]'],
              ['Vivo', 'text-[10px]'],
            ].map(([topic, size]) => (
              <span key={topic} className={cx('rounded-[6px] border border-line bg-surface-2 px-2 py-0.5 text-muted', size)}>
                {topic}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
