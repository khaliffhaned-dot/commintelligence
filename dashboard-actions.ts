// "What needs you": the few things on this page that call for a decision, worked out by fixed rules over the numbers already on it.
//
// An executive opens the briefing to know what to do next, so the page leads with this and puts the evidence one click behind each line.
// Nothing here is written or rated by a model. Each rule has a minimum sample, because a rule that fires on three articles teaches people
// to ignore the panel, and each line says how many articles it stands on. The sentiment tags behind most rules are AI estimates, which is
// why the lines that lean on them say "tagged".
//
// Ranked, then cut to FOUR: a list of eight "priorities" is not a priority list.

export type Level = 'act' | 'watch' | 'note' | 'clear';
/** What the button does: open the stored coverage behind the line, open another screen, or fetch the latest news. */
export type Target = { kind: 'coverage'; sentiment?: string; sector?: string } | { kind: 'view'; view: string } | { kind: 'pull' };
/** The key number a line belongs under: the page puts each line inside that tile, not in a list of its own. */
export type TileId = 'net' | 'articles' | 'negative' | 'sector';
export interface Action { level: Level; tile: TileId; title: string; why: string; cta: string; target: Target }

export interface ActionInput {
    tagged: number;                       // articles with a sentiment tag, last 7 days
    net: number | null;                   // positive minus negative, as a share of tagged
    negShare: number;                     // negative articles as a share of tagged, 0 to 1
    todayAlert: string;                   // the "negative today" rule's own sentence, or ''
    negativeLatest: number;               // negative headlines among the latest articles
    sectors: { name: string; pos: number; neg: number; total: number }[]; // named sectors only
    spike: { label: string; n: number; ratio: number } | null;
    objectives: { total: number; met: number; behind: number };
    stale: boolean;                       // newest articles are over an hour old
    canPull: boolean;
}

export const LEVEL_ORDER: Level[] = ['act', 'watch', 'note', 'clear'];
export const MAX_ACTIONS = 4;
/** Fewer tagged articles than this in a sector and its tone says nothing. */
export const MIN_SECTOR_SAMPLE = 5;

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const sign = (v: number) => (v > 0 ? '+' : '') + v;

export function actionsFor(i: ActionInput): Action[] {
    const out: Action[] = [];

    if (i.todayAlert) {
        out.push({ level: 'act', tile: 'negative', title: 'Negative coverage is rising today', why: i.todayAlert, cta: 'See the stories', target: { kind: 'coverage', sentiment: 'Negative' } });
    } else if (i.net !== null && i.tagged >= 20 && (i.net <= -15 || i.negShare >= 0.4)) {
        out.push({ level: 'act', tile: 'negative', title: 'The week leans negative', why: `Net sentiment ${sign(i.net)} across ${plural(i.tagged, 'tagged article')}; ${Math.round(i.negShare * 100)}% are negative.`, cta: 'See the negative coverage', target: { kind: 'coverage', sentiment: 'Negative' } });
    }

    if (i.negativeLatest > 0) {
        out.push({ level: 'watch', tile: 'negative', title: `Review ${plural(i.negativeLatest, 'negative story').replace('storys', 'stories')}`, why: 'Among the latest articles. Decide whether any needs a response.', cta: 'Open them', target: { kind: 'coverage', sentiment: 'Negative' } });
    }

    // the sector whose tone is worst, if it has enough articles to mean something
    const worst = i.sectors.filter((s) => s.total >= MIN_SECTOR_SAMPLE)
        .map((s) => ({ ...s, net: Math.round(((s.pos - s.neg) / s.total) * 100) }))
        .sort((a, b) => a.net - b.net)[0];
    if (worst && worst.net <= -20) {
        out.push({ level: 'watch', tile: 'sector', title: `${worst.name} leans negative`, why: `Net sentiment ${sign(worst.net)} across ${plural(worst.total, 'tagged article')}.`, cta: `See ${worst.name} coverage`, target: { kind: 'coverage', sector: worst.name } });
    }

    if (i.spike) {
        out.push({ level: 'watch', tile: 'articles', title: `Coverage spiked on ${i.spike.label}`, why: `${plural(i.spike.n, 'article')}, ${i.spike.ratio}× the usual day. Find out what drove it.`, cta: 'See the newest coverage', target: { kind: 'coverage' } });
    }

    if (i.objectives.behind > 0) {
        out.push({ level: 'watch', tile: 'net', title: `${plural(i.objectives.behind, 'objective')} behind`, why: `${i.objectives.met} of ${i.objectives.total} objectives are met so far.`, cta: 'Open objectives', target: { kind: 'view', view: 'measure-objectives-view' } });
    }

    if (i.stale) {
        out.push({ level: 'note', tile: 'articles', title: 'The numbers may be out of date', why: 'The newest article is more than an hour old.', cta: i.canPull ? 'Pull latest' : 'Refresh', target: { kind: 'pull' } });
    }
    if (i.tagged < 20 && i.tagged > 0) {
        out.push({ level: 'note', tile: 'net', title: 'Tone rests on very few articles', why: `Only ${plural(i.tagged, 'article')} carry a sentiment tag, so the sentiment figures can swing on one story.`, cta: 'See the tagged coverage', target: { kind: 'coverage' } });
    }

    const ranked = out.sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level)).slice(0, MAX_ACTIONS);
    // notes alone are already an answer ("the numbers are thin", "they are stale"); an "all clear" beside them would contradict them
    if (ranked.length) return ranked;

    // nothing at all: say so, once, with what it rests on, rather than leaving an empty panel
    const calm: Action = i.tagged >= 20
        ? { level: 'clear', tile: 'net', title: 'Nothing needs action', why: `Tone is steady across ${plural(i.tagged, 'tagged article')} and no sector or day stands out.`, cta: 'See the tagged coverage', target: { kind: 'coverage' } }
        : { level: 'clear', tile: 'net', title: 'Nothing needs action yet', why: 'Not enough tagged coverage to judge tone. This panel fills in as articles are collected.', cta: i.canPull ? 'Pull latest' : 'Refresh', target: { kind: 'pull' } };
    return [calm];
}
