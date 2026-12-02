// Search queries for Malaysian news in four languages. One plain syntax for all of them:
//   petronas OR 国油        either (OR must be capitalised)
//   maybank loan            both words
//   "harga minyak"          the exact phrase
//   petronas -boikot        petronas, but not boikot
// Chinese needs no word splitting here: a Chinese term is matched as a run of characters. Traditional and Simplified forms of the common
// characters are tried together, so 國油 finds 国油 and the other way round. This is a small table of characters common in Malaysian
// news and brand names, not a full converter.
import { asciiLower } from './sqltext.js';

const PAIRS = '國国 馬马 來来 亞亚 華华 經经 濟济 時时 與与 為为 們们 這这 個个 說说 會会 對对 發发 業业 長长 開开 關关 門门 問问 間间 電电 車车 銀银 行行 價价 貨货 稅税 預预 議议 員员 黨党 選选 舉举 區区 圍围 動动 務务 產产 學学 醫医 藥药 國国 油油 實实 該该 將将 並并 後后 現现 場场 計计 劃划 總总 統统 臺台 灣湾 澳澳 門门 馬马 幣币 機机 構构 業业 團团 體体 權权 題题 視视 頻频 報报 導导 聞闻 評评 論论 協协 約约 設设 備备 資资 訊讯 網网 絡络 運运 輸输 費费 補补 貼贴 廠厂 廣广 場场 滿满 還还 無无 難难 讓让 負负 擔担 億亿 萬万 與与 專专 項项 證证 據据 訴诉 訟讼 罰罚 條条 歷历 戰战 爭争 傳传 統统 環环 境境 風风 險险 損损 傷伤 殺杀 衝冲 擊击 係系 關关';
const T2S = new Map(), S2T = new Map();
for (const p of PAIRS.split(/\s+/)) { const [t, s] = Array.from(p); if (t && s && t !== s) { T2S.set(t, s); if (!S2T.has(s)) S2T.set(s, t); } }
const HAN = /[㐀-䶿一-鿿豈-﫿]/;
const map = (s, m) => { let o = ''; for (const c of s) o += m.get(c) ?? c; return o; };

/** The forms of a term to look for: as typed, and with its common Chinese characters made Simplified and Traditional. */
export function variants(term) {
    const t = String(term);
    return [...new Set([t, map(t, T2S), map(t, S2T)])];
}

const MAX_GROUPS = 6, MAX_TERMS = 4, MAX_EXCLUDE = 4;
const usable = (t) => (HAN.test(t) ? t.length >= 1 : t.length >= 2);

/** Reads a query into { groups: [[term, ...], ...], exclude: [term, ...] }: any group may match, every term in a group must, no excluded term may. */
export function parseQuery(q) {
    const groups = [[]], exclude = [];
    const re = /"([^"]+)"|(\S+)/g;
    let m;
    while ((m = re.exec(String(q || '').slice(0, 200)))) {
        if (m[1] !== undefined) { const t = m[1].trim(); if (usable(t)) groups[groups.length - 1].push(t); continue; }
        const w = m[2];
        if (w === 'OR') { if (groups[groups.length - 1].length && groups.length < MAX_GROUPS) groups.push([]); continue; }
        if (w.length > 1 && w[0] === '-') { const t = w.slice(1); if (usable(t) && exclude.length < MAX_EXCLUDE) exclude.push(t); continue; }
        if (usable(w) && groups[groups.length - 1].length < MAX_TERMS) groups[groups.length - 1].push(w);
    }
    return { groups: groups.filter((g) => g.length), exclude };
}

/** SQL for "this column matches the query", with its bound values. INSTR, not LIKE: D1 refuses long LIKE patterns. A query with no usable term matches nothing. */
export function matchSql(column, parsed) {
    if (!parsed.groups.length) return { clause: '0', args: [] };
    const args = [];
    const has = (t) => { const vs = variants(t); args.push(...vs.map(asciiLower)); return `(${vs.map(() => `INSTR(LOWER(${column}), ?) > 0`).join(' OR ')})`; };
    const pos = parsed.groups.map((g) => `(${g.map(has).join(' AND ')})`).join(' OR ');
    const neg = parsed.exclude.map((t) => `NOT ${has(t)}`);
    return { clause: `((${pos})${neg.length ? ' AND ' + neg.join(' AND ') : ''})`, args };
}
