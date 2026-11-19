// Shared helpers for the Malaysia intel pipeline (direct outlet RSS -> Workers AI tagging -> D1).

export const SECTORS = [
    'Banking & Finance', 'Energy & Utilities', 'Plantation & Agriculture', 'Technology & Digital',
    'Telecom & Media', 'Property & Construction', 'Manufacturing & Trade', 'Healthcare',
    'Education', 'Transport & Logistics', 'Retail & Consumer', 'Tourism & Hospitality',
    'Environment & Climate', 'Regulation & Policy', 'Other',
];
export const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];
// Barcelona Principle 2: the stakeholder audience a story chiefly concerns or addresses.
export const AUDIENCES = ['Government & Regulators', 'Business & Industry', 'Investors & Markets', 'Consumers & Public', 'Civil Society & NGOs', 'Workforce & Unions', 'General public interest'];
export const METRICS = {
    volume: 'Coverage volume (articles)',
    positive_share: 'Positive share of coverage (%)',
    negative_share: 'Negative share of coverage (%)',
    net_sentiment: 'Net sentiment (-100 to +100)',
    share_of_voice: 'Share of voice (%)',
};

// Direct outlet feeds. Google News RSS is not used: Google refuses requests from Cloudflare (HTTP 503), so the licensed
// GNews API (see gnews.js) is the Google-News-style source instead. Sector, sentiment and audience are AI-tagged.
// Feeds below were confirmed live or from recent official/Feeder sources. Failed feeds are skipped gracefully by pull.js.
export const FEEDS = [
    // English — national & business
    { name: 'Free Malaysia Today', url: 'https://www.freemalaysiatoday.com/feed' },
    { name: 'Free Malaysia Today', url: 'https://www.freemalaysiatoday.com/category/nation/feed' },
    { name: 'Free Malaysia Today', url: 'https://www.freemalaysiatoday.com/category/business/feed' },
    { name: 'Free Malaysia Today', url: 'https://www.freemalaysiatoday.com/category/highlight/feed' },
    { name: 'New Straits Times', url: 'https://www.nst.com.my/feed' },
    { name: 'Malaysiakini', url: 'https://www.malaysiakini.com/rss/en/news.rss' },
    { name: 'Malay Mail', url: 'https://www.malaymail.com/feed/rss/money' },
    { name: 'Malay Mail', url: 'https://www.malaymail.com/feed/rss/malaysia' },
    { name: 'The Malaysian Reserve', url: 'https://themalaysianreserve.com/feed/' },
    { name: 'Business Today', url: 'https://www.businesstoday.com.my/feed/' },
    { name: 'Focus Malaysia', url: 'https://focusmalaysia.my/feed/' },
    { name: 'Malaysia Now', url: 'https://www.malaysianow.com/feed' },
    { name: 'CodeBlue', url: 'https://codeblue.galencentre.org/feed/' },
    { name: 'The Borneo Post', url: 'https://www.theborneopost.com/feed/' },
    { name: 'The Sun', url: 'https://www.thesundaily.my/rss/home' },
    { name: 'The Sun', url: 'https://www.thesundaily.my/rss/local' },
    { name: 'The Sun', url: 'https://www.thesundaily.my/rss/business' },
    { name: 'Bernama', url: 'https://www.bernama.com/en/rssfeed.php' },
    { name: 'The Edge Malaysia', url: 'https://www.theedgemalaysia.com/feed' },
    { name: 'The Vibes', url: 'https://www.thevibes.com/feed' },
    { name: 'Digital News Asia', url: 'https://www.digitalnewsasia.com/rss.xml' },
    { name: 'iMoney', url: 'https://www.imoney.my/articles/feed' },

    // East Malaysia + Chinese + Tamil
    { name: 'Sarawak Tribune', url: 'https://www.sarawaktribune.com/feed/' },
    { name: 'Malaysiakini 中文', url: 'https://www.malaysiakini.com/rss/zh/news.rss' },
    { name: 'Makkal Osai', url: 'https://makkalosai.com.my/feed/' },
    { name: 'Sin Chew Daily', url: 'https://www.sinchew.com.my/rss.xml' },
    { name: 'China Press', url: 'https://www.chinapress.com.my/feed' },
    { name: 'Nanyang / eNanyang', url: 'https://www.enanyang.my/feed' },
    { name: 'Oriental Daily', url: 'https://www.orientaldaily.com.my/feed' },
    { name: 'Guang Ming Daily', url: 'https://www.guangming.com.my/feed' },
    { name: 'Kwong Wah Yit Poh', url: 'https://www.kwongwah.com.my/feed' },
    { name: 'Malaysia Nanban', url: 'https://www.nanban.com.my/feed' },

    // Malay-language outlets (AI tagger handles BM headlines)
    { name: 'Harian Metro', url: 'https://www.hmetro.com.my/feed' },
    { name: 'Berita Harian', url: 'https://www.bharian.com.my/feed' },
    { name: 'Utusan Malaysia', url: 'https://www.utusan.com.my/feed/' },
    { name: 'Kosmo!', url: 'https://www.kosmo.com.my/feed/' },
    { name: 'Sinar Harian', url: 'https://www.sinarharian.com.my/feed' },
    { name: 'Astro Awani', url: 'https://www.astroawani.com/feed' },

    // Related blogs & specialist sites (tech, auto, digital — high signal for Malaysian market)
    { name: 'SoyaCincau', url: 'https://www.soyacincau.com/feed/' },
    { name: 'Lowyat.NET', url: 'https://www.lowyat.net/feed/' },
    { name: 'Paul Tan', url: 'https://paultan.org/feed/' },
    { name: 'Amanz', url: 'https://cms.amanz.my/feed/' },
];

const ENTITIES = { '&': '&', '<': '<', '>': '>', '"': '"', '&#39;': "'", ''': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (m) => ENTITIES[m]);
const unwrap = (s) => decode(s.replace(/^<!\[CDATA\[|\]\]>$/g, '').trim());
const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
    return m ? unwrap(m[1]) : '';
};

export function parseRss(xml, limit = 10, defaultSource = 'Unknown') {
    const out = [];
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const block = m[1];
        const source = tag(block, 'source');
        let title = tag(block, 'title');
        if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
        const url = tag(block, 'link');
        const published = Date.parse(tag(block, 'pubDate'));
        if (!title || !url || Number.isNaN(published)) continue;
        out.push({ title, url, source: source || defaultSource, publishedAt: Math.floor(published / 1000) });
        if (out.length >= limit) break;
    }
    return out;
}

export async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function extractJson(text) {
    const cleaned = String(text || '').replace(/```(?:json)?/gi, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s === -1 || e <= s) throw new Error('no JSON object');
    return JSON.parse(cleaned.slice(s, e + 1));
}

export const json = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
