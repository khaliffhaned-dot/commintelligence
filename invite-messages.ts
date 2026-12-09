// Invitation messages for trial links, by channel and by who is being invited. Pure text: nothing is sent from here, the admin copies it.
// The honest notes (a trial version, registration in progress, AI results are estimates) are in every message that carries a link.

export type Channel = 'linkedin-connect' | 'linkedin-dm' | 'whatsapp-en' | 'whatsapp-bm' | 'email';
export type Audience = 'agency' | 'inhouse' | 'public' | 'vip';

export const CHANNELS: { id: Channel; label: string }[] = [
    { id: 'whatsapp-en', label: 'WhatsApp (English)' },
    { id: 'whatsapp-bm', label: 'WhatsApp (Bahasa Malaysia)' },
    { id: 'linkedin-connect', label: 'LinkedIn connection request' },
    { id: 'linkedin-dm', label: 'LinkedIn message' },
    { id: 'email', label: 'Email' },
];
export const AUDIENCES: { id: Audience; label: string }[] = [
    { id: 'agency', label: 'PR or comms agency' },
    { id: 'inhouse', label: 'In-house corporate comms' },
    { id: 'public', label: 'Government, politics or NGO' },
    { id: 'vip', label: 'Reputable person (senior or public figure)' },
];

export interface InviteInput { channel: Channel; audience: Audience; name: string; days: number; link: string; sender: string }

const WHAT: { [k in Audience]: string } = {
    agency: 'client coverage for all your clients in one place, a daily AI briefing with a next step written for the client, and weekly and monthly PDF reports',
    inhouse: 'what Malaysian news and social are saying about your organisation, a daily AI briefing with a suggested next step, and a claim check before you respond',
    public: 'Malaysian news and social coverage for a named organisation, person, party or NGO, with sourced online research and claim checks, and nothing hidden or reported automatically',
    vip: 'what Malaysian news and social are saying about you and your organisation, with a short daily briefing and every figure linked to its source',
};
const WHAT_BM: { [k in Audience]: string } = {
    agency: 'liputan untuk semua klien di satu tempat, ringkasan AI harian dengan langkah seterusnya untuk klien, dan laporan PDF mingguan serta bulanan',
    inhouse: 'apa yang dikatakan berita dan media sosial Malaysia tentang organisasi anda, ringkasan AI harian dengan cadangan langkah seterusnya, dan semakan dakwaan sebelum anda bertindak balas',
    public: 'liputan berita dan media sosial Malaysia untuk organisasi, individu, parti atau NGO tertentu, dengan penyelidikan dalam talian bersumber dan semakan dakwaan, tanpa apa-apa disembunyikan atau dilaporkan secara automatik',
    vip: 'apa yang dikatakan berita dan media sosial Malaysia tentang anda dan organisasi anda, dengan ringkasan harian pendek dan setiap angka dipautkan kepada sumbernya',
};
const NOTE = 'It is a trial version, registration with the relevant Malaysian authorities is in progress, and AI results are estimates, so please double-check anything important.';
const NOTE_BM = 'Ini versi percubaan, pendaftaran dengan pihak berkuasa Malaysia yang berkaitan sedang dijalankan, dan keputusan AI hanyalah anggaran, jadi sila semak perkara penting.';
const first = (n: string) => (n || '').trim().split(/\s+/)[0] || 'there';

export function buildInvite(i: InviteInput): string {
    const n = i.name.trim() || 'there', f = first(i.name), me = i.sender.trim() || 'me', d = i.days;
    const vip = i.audience === 'vip';
    switch (i.channel) {
        case 'linkedin-connect': return vip
            ? `Dear ${n}, I respect your work. I build PRVAIL, a Malaysian media monitoring tool, and would value your perspective. May I connect?`
            : `Hi ${f}, I build PRVAIL, a media monitoring tool for Malaysian communications teams (EN, BM, 中文, தமிழ்). I'd value your honest view. Happy to connect?`;
        case 'linkedin-dm':
        case 'email': {
            const open = vip ? `Dear ${n},\n\nThank you for connecting. I will be brief.` : `Hi ${f}, thanks for connecting.`;
            const ask = vip
                ? `I would be honoured if you would try it privately. The link below opens your own ${d}-day trial space, works once, and nothing in it is shared with anyone. If it helps, I can also walk you through it personally in fifteen minutes.`
                : `Could I give you a private trial link? It opens a ${d}-day trial and works once. I'd value honest feedback more than praise.`;
            return `${open}\n\nI'm building PRVAIL, a media monitoring and PR platform made for Malaysia. It gives you ${WHAT[i.audience]}. I lead Ethics and Standards on a subcommittee of the Public Relations Practitioners Society of Malaysia; PRVAIL is my personal project and independent of the Society.\n\n${ask}\n\n${i.link}\n\n${NOTE}\n\n${vip ? 'With respect' : 'Thank you'},\n${me}`;
        }
        case 'whatsapp-bm': return vip
            ? `Assalamualaikum / salam sejahtera ${n}. Saya ${me}. Saya bina PRVAIL, platform pemantauan media untuk Malaysia: ${WHAT_BM.vip}. Dengan segala hormat, sudi cuba ruang percubaan peribadi ${d} hari ini (sekali guna)? ${i.link}\n${NOTE_BM} Saya juga boleh bantu menerangkannya secara peribadi. Terima kasih.`
            : `Hai ${f}, saya ${me}. Saya bina PRVAIL, platform pemantauan media dan PR untuk Malaysia: ${WHAT_BM[i.audience]}. Sudi cuba dan beritahu saya pendapat jujur anda? Pautan percubaan peribadi (${d} hari, sekali guna): ${i.link}\n${NOTE_BM} Terima kasih!`;
        default: return vip
            ? `Dear ${n}, this is ${me}. I built PRVAIL, a media monitoring platform made for Malaysia: ${WHAT.vip}. With respect, may I offer you a private ${d}-day trial space? It works once and nothing in it is shared: ${i.link}\n${NOTE} I would be glad to walk you through it personally. Thank you.`
            : `Hi ${f}, it's ${me}. I built PRVAIL, a media monitoring and PR platform made for Malaysia: ${WHAT[i.audience]}. Would you try it and tell me honestly what works? Your private trial link (${d} days, works once): ${i.link}\n${NOTE} Thank you!`;
    }
}
