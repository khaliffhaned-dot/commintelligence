import { ticker } from '../content'

// The strip under the header reads like a news wire: a LIVE label, the age of
// the newest item, then a slow marquee of the latest tagged headlines.
const badges: Record<string, string> = {
  'Utusan Malaysia': '#0b4d8c',
  'New Straits Times': '#b3272d',
  'Harian Metro': '#8c2d7a',
  'Berita Harian': '#1a5f37',
  SoyaCincau: '#16536b',
  'Free Malaysia Today': '#a63b12',
  'Dayak Daily': '#2b5d3f',
  东方日报: '#7a2020',
}

export function LiveTicker() {
  const items = [...ticker.items, ...ticker.items]
  return (
    <div className="border-b border-line bg-surface">
      <div className="flex items-stretch">
        <div className="flex shrink-0 items-center gap-2 border-r border-line px-4 pl-5 sm:pl-8">
          <span className="round size-2 bg-[#c0392b]" />
          <span className="text-[12px] font-semibold tracking-[0.06em] text-fg">LIVE</span>
          <span className="hidden text-[12px] text-faint sm:inline">{ticker.newest}</span>
        </div>
        <div className="relative min-w-0 flex-1 overflow-hidden py-2.5 [mask-image:linear-gradient(to_right,#000_92%,transparent)]">
          <ul className="flex w-max animate-marquee items-center gap-8 hover:[animation-play-state:paused]">
            {items.map((item, i) => (
              <li key={`${item.title}-${i}`} className="flex items-center gap-2.5 whitespace-nowrap text-[12.5px]">
                <span
                  className="grid size-4 shrink-0 place-items-center rounded-[3px] text-[7px] font-bold uppercase text-white"
                  style={{ background: badges[item.source] ?? '#5b625d' }}
                  aria-hidden
                >
                  {item.source.slice(0, 3)}
                </span>
                <span className="font-semibold text-fg">{item.source}</span>
                <span className="text-muted">{item.title}</span>
                <span className="text-faint">{item.when}</span>
                <span aria-hidden className="ml-2 size-1.5 rotate-45 bg-[#d9a13b]" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
