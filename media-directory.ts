// A reference directory of Malaysian news and broadcast outlets, for the Media List. It lists outlets, not people: no journalist names, no email
// addresses. It was compiled from public information, so details can go out of date; the screen says so and each entry is added as a
// "newsroom" contact for the team to complete with a named journalist and a verified email before any outreach.

export type OutletType = 'Newspaper' | 'News agency' | 'Online news' | 'Business' | 'Tech' | 'TV' | 'Radio';
export type OutletLanguage = 'English' | 'Malay' | 'Chinese' | 'Tamil' | 'Multilingual';
export interface Outlet { name: string; type: OutletType; language: OutletLanguage; site?: string }

const o = (name: string, type: OutletType, language: OutletLanguage, site?: string): Outlet => ({ name, type, language, ...(site ? { site } : {}) });

export const MEDIA_DIRECTORY: Outlet[] = [
    // National news agency
    o('Bernama', 'News agency', 'Multilingual', 'bernama.com'),
    // English newspapers
    o('The Star', 'Newspaper', 'English', 'thestar.com.my'),
    o('New Straits Times', 'Newspaper', 'English', 'nst.com.my'),
    o('The Sun', 'Newspaper', 'English', 'thesun.my'),
    o('Malay Mail', 'Newspaper', 'English', 'malaymail.com'),
    o('The Borneo Post', 'Newspaper', 'English', 'theborneopost.com'),
    o('Daily Express (Sabah)', 'Newspaper', 'English', 'dailyexpress.com.my'),
    // Business
    o('The Edge Malaysia', 'Business', 'English', 'theedgemalaysia.com'),
    o('The Malaysian Reserve', 'Business', 'English', 'themalaysianreserve.com'),
    o('Focus Malaysia', 'Business', 'English', 'focusmalaysia.my'),
    o('BFM 89.9', 'Radio', 'English', 'bfm.my'),
    // Online news
    o('Free Malaysia Today', 'Online news', 'Multilingual', 'freemalaysiatoday.com'),
    o('Malaysiakini', 'Online news', 'Multilingual', 'malaysiakini.com'),
    o('The Vibes', 'Online news', 'English', 'thevibes.com'),
    o('The Malaysian Insight', 'Online news', 'English', 'themalaysianinsight.com'),
    o('MalaysiaNow', 'Online news', 'English', 'malaysianow.com'),
    o('Scoop', 'Online news', 'English', 'scoop.my'),
    o('SAYS', 'Online news', 'English', 'says.com'),
    o('Sinar Daily', 'Online news', 'Malay', 'sinardaily.my'),
    o('Astro Awani', 'Online news', 'Malay', 'astroawani.com'),
    // Tech
    o('Lowyat.NET', 'Tech', 'English', 'lowyat.net'),
    o('SoyaCincau', 'Tech', 'English', 'soyacincau.com'),
    // Malay newspapers
    o('Berita Harian', 'Newspaper', 'Malay', 'bharian.com.my'),
    o('Harian Metro', 'Newspaper', 'Malay', 'hmetro.com.my'),
    o('Utusan Malaysia', 'Newspaper', 'Malay', 'utusan.com.my'),
    o('Sinar Harian', 'Newspaper', 'Malay', 'sinarharian.com.my'),
    o('Kosmo!', 'Newspaper', 'Malay', 'kosmo.com.my'),
    o('Harakah', 'Newspaper', 'Malay', 'harakahdaily.net'),
    // Chinese newspapers
    o('Sin Chew Daily', 'Newspaper', 'Chinese', 'sinchew.com.my'),
    o('China Press', 'Newspaper', 'Chinese', 'chinapress.com.my'),
    o('Guang Ming Daily', 'Newspaper', 'Chinese', 'guangming.com.my'),
    o('Nanyang Siang Pau', 'Newspaper', 'Chinese', 'enanyang.my'),
    o('Oriental Daily News', 'Newspaper', 'Chinese', 'orientaldaily.com.my'),
    o('Kwong Wah Yit Poh', 'Newspaper', 'Chinese', 'kwongwah.com.my'),
    // Tamil newspapers
    o('Tamil Nesan', 'Newspaper', 'Tamil'),
    o('Malaysia Nanban', 'Newspaper', 'Tamil'),
    o('Makkal Osai', 'Newspaper', 'Tamil'),
    o('Vanakkam Malaysia', 'Newspaper', 'Tamil', 'vanakkammalaysia.com'),
    // Television
    o('RTM (TV1 and TV2)', 'TV', 'Multilingual', 'rtm.gov.my'),
    o('TV3', 'TV', 'Malay'),
    o('NTV7', 'TV', 'Malay'),
    o('8TV', 'TV', 'Chinese'),
    o('TV9', 'TV', 'Malay'),
    o('Bernama TV', 'TV', 'Multilingual'),
    // Radio
    o('RTM Nasional FM', 'Radio', 'Malay'),
    o('RTM Traxx FM', 'Radio', 'English'),
    o('RTM Ai FM', 'Radio', 'Chinese'),
    o('RTM Minnal FM', 'Radio', 'Tamil'),
    o('Hitz', 'Radio', 'English'),
    o('Mix', 'Radio', 'English'),
    o('Lite', 'Radio', 'English'),
    o('Era', 'Radio', 'Malay'),
    o('Sinar', 'Radio', 'Malay'),
    o('Suria', 'Radio', 'Malay'),
    o('Hot FM', 'Radio', 'Malay'),
    o('MY FM', 'Radio', 'Chinese'),
    o('Melody', 'Radio', 'Chinese'),
    o('Raaga', 'Radio', 'Tamil'),
];

export const OUTLET_TYPES: OutletType[] = ['Newspaper', 'News agency', 'Online news', 'Business', 'Tech', 'TV', 'Radio'];
export const OUTLET_LANGUAGES: OutletLanguage[] = ['English', 'Malay', 'Chinese', 'Tamil', 'Multilingual'];

/** The entries that match a search text, a type and a language (an empty value means "any"). */
export function filterDirectory(list: Outlet[], q: string, type: string, language: string): Outlet[] {
    const needle = q.trim().toLowerCase();
    return list.filter((x) => (!type || x.type === type) && (!language || x.language === language) && (!needle || x.name.toLowerCase().includes(needle) || (x.site || '').includes(needle)));
}

const cell = (v: string) => `"${String(v).replace(/"/g, '""')}"`;

/** CSV text in the Media List's own import format (name, outlet, email, beat, notes), one newsroom contact per outlet and no email addresses. */
export function directoryCsv(list: Outlet[]): string {
    const rows = list.map((x) => [`${x.name} newsroom`, x.name, '', `${x.type}, ${x.language}`, `Outlet listing${x.site ? ` (${x.site})` : ''}. Add a named journalist and a checked email before outreach.`].map(cell).join(','));
    return ['name,outlet,email,beat,notes', ...rows].join('\n');
}
