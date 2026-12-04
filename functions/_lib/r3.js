// 3R watch: Malaysian coverage that touches Race, Religion or Royalty, the subjects the law and public order treat as most sensitive.
// This is a keyword layer over a headline. It finds stories that are ABOUT these subjects and says how heated the wording is; it does not judge
// whether anything unlawful was said, and a mention is not a finding. It is deliberately conservative: ordinary brand names (Royal Selangor,
// Bank Islam, the Royal Malaysian Police) and everyday words (a race at Sepang, Chinese New Year) are not flagged. A person should read the story.
// The AI tagger separately flags text that itself attacks people for race or religion (risk "hate_racial"). This layer covers the wider news around it.

// Names that contain a trigger word but are not about the subject. Removed before matching.
const BRANDS = /\b(royal (?:selangor|malaysian|enfield|dutch|caribbean|mail|bank|canin|albert|ascot|doulton|oak|philips|mint|bank of)|bank islam|maybank islamic|cimb islamic|hong leong islamic|rhb islamic|affin islamic|islamic (?:bank\w*|financ\w*|fund\w*|insurance)|takaful|sukuk|halal (?:industry|certification|hub|economy|food|product\w*)|chinese new year|cny|deepavali|hari raya|christmas sale|indian ocean|formula (?:1|one)|race (?:to|for|against)|racing|motorsport|grand prix|rally)\b/gi;

const T = {
    royalty: {
        strong: /\b(yang di-?pertuan agong|ydpa|agong|dymm|duli yang maha mulia|sultan(?:ah)? (?:of|johor|selangor|perak|kedah|kelantan|terengganu|pahang|perlis|negeri sembilan)|sultan(?:ah)? (?:nazrin|ibrahim|abdullah|sharafuddin|mizan|muhammad v|iskandar|salahuddin|idris|nazrin shah)|tuanku|yamtuan|undang(?: luak)?|permaisuri|tunku mahkota|tengku mahkota|raja muda|titah|majlis raja-?raja|conference of rulers|institusi diraja|royal institution|monarch\w*|lese[- ]majest\w*|derhaka|menghina (?:raja|sultan|agong)|penghinaan (?:raja|sultan|institusi diraja)|insult\w* (?:the )?(?:king|sultan|agong|royal\w*|monarch\w*)|(?:the )?(?:king|sultan|agong) was insulted)\b|最高元首|苏丹|君主|王室/i,
        weak: /\b(raja|sultan|sultanah|tengku|tunku|istana|royal family|royalty|diraja)\b/i,
    },
    religion: {
        strong: /\b(jakim|fatwa|murtad|apostasy|apostate|blasphem\w*|penghinaan agama|hina(?:an)? (?:islam|agama|nabi|rasul|kristian|hindu|buddha)|insult\w* (?:islam|the prophet|religion|hindu\w*|christian\w*|buddhis\w*)|desecrat\w*|proselytis\w*|proselytiz\w*|kalimah allah|allah (?:word|kalimah)|religious (?:tension|sensitiv\w*|harmony|conversion|row|dispute|provocation|extremis\w*)|akidah|ajaran sesat|deviant teaching\w*|mahkamah syariah|shariah court|syariah court|unilateral conversion|forced conversion|conversion to islam|(?:temple|kuil|church|gereja|mosque|masjid|surau) (?:attack\w*|vandal\w*|demolit\w*|desecrat\w*|dirobohkan|dibakar|dirosakkan)|(?:attack\w*|vandal\w*|demolit\w*|desecrat\w*|burn\w*) (?:on |of )?(?:a |the )?(?:temple|church|mosque|surau))\b|亵渎|宗教/i,
        weak: /\b(islam\w*|muslim\w*|christian\w*|hindu\w*|buddhis\w*|sikh\w*|mosque|masjid|surau|church|gereja|temple|kuil|ustaz|pastor|imam|interfaith|agama)\b/i,
    },
    race: {
        strong: /\b(perkauman|racis[tm]\w*|racial(?:ly)?|ketuanan melayu|malay supremacy|chinese chauvinis\w*|pendatang|ethnic (?:tension|clash|conflict|riot\w*|violence)|13 may|13 mei|ucapan kebencian|hate speech|go back to (?:china|india)|race[- ]baiting|bangsa (?:cina|india)|kaum (?:cina|india|melayu) (?:dihina|dikecam))\b|种族|华人 ?(?:歧视)/i,
        weak: null,
    },
};
const HEAT = /\b(insult\w*|hina\w*|penghinaan|provok\w*|tension|ketegangan|tegang|clash\w*|riot\w*|rusuhan|sedition|hasutan|menghasut|incit\w*|section 233|seksyen 233|police report|laporan polis|investigat\w*|siasat\w*|arrest\w*|ditahan|tahan|charged|didakwa|dakwa\w*|remand|viral|backlash|outrage|marah|kecam\w*|condemn\w*|protest\w*|bantah\w*|boikot|boycott|unrest|defam\w*|fitnah|apolog\w*|minta maaf|summon\w*|dipanggil|banned?|larang\w*)\b|煽动|抗议|报案|道歉/i;

/** { cats, heated, level, hits } for a headline, or null when it is not about race, religion or royalty. level is "issue" (heated wording) or "mention". */
export function detect3R(text) {
    const s = String(text || '').replace(BRANDS, ' ');
    if (s.trim().length < 8) return null;
    const cats = [], hits = [];
    for (const [cat, p] of Object.entries(T)) {
        const strong = s.match(p.strong);
        let n = strong ? 2 : 0; if (strong) hits.push(String(strong[0]).toLowerCase());
        if (!strong && p.weak) { const g = new RegExp(p.weak.source, 'gi'); const w = [...s.matchAll(g)].map((m) => m[0].toLowerCase()); if (new Set(w).size >= 2) { n = 2; hits.push(...new Set(w)); } }
        if (n >= 2) cats.push(cat);
    }
    if (!cats.length) return null;
    const heated = HEAT.test(s);
    return { cats, heated, level: heated ? 'issue' : 'mention', hits: [...new Set(hits)].slice(0, 6) };
}

export const CAT_LABELS = { race: 'Race', religion: 'Religion', royalty: 'Royalty' };
export const R3_NOTE = 'A keyword reading of headlines: it finds stories about race, religion or royalty and how heated the wording is. A mention is not a finding, and it cannot tell whether anything unlawful was said. Read the story, and take legal advice before acting on a possible offence.';
