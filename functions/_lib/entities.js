// A directory of the names that matter in Malaysian news: parties, government bodies, companies, places and recurring national issues. Each has aliases,
// so "KWSP", "EPF" and "Kumpulan Wang Simpanan Pekerja" count as one. Matching is by dictionary: it finds names on this list only, and it is kept by hand.
// Ported from the mediamonitor project, with ambiguous short words made case-sensitive.

export const ENTITIES = [
  // ── Coalitions & parties ─────────────────────────────────────────────
  { name: "Pakatan Harapan", type: "party", aliases: ["pakatan harapan"] },
  { name: "Barisan Nasional", type: "party", aliases: ["barisan nasional"] },
  { name: "Perikatan Nasional", type: "party", aliases: ["perikatan nasional"] },
  { name: "UMNO", type: "party", aliases: ["umno"] },
  { name: "PAS", type: "party", aliases: ["pas"] },
  { name: "DAP", type: "party", aliases: ["dap"] },
  { name: "PKR", type: "party", aliases: ["pkr", "keadilan"] },
  { name: "Bersatu", type: "party", aliases: ["bersatu", "ppbm"] },
  { name: "Amanah", type: "party", aliases: ["amanah"] },
  { name: "MCA", type: "party", aliases: ["mca"] },
  { name: "MIC", type: "party", aliases: ["mic"] },
  { name: "GPS", type: "party", aliases: ["gps", "gabungan parti sarawak"] },
  { name: "GRS", type: "party", aliases: ["grs", "gabungan rakyat sabah"] },
  { name: "Warisan", type: "party", aliases: ["warisan"] },
  { name: "MUDA", type: "party", aliases: ["muda"] },

  // ── Government & agencies ────────────────────────────────────────────
  { name: "PDRM (Police)", type: "government", aliases: ["pdrm", "polis diraja", "royal malaysia police"] },
  { name: "SPRM (MACC)", type: "government", aliases: ["sprm", "macc", "suruhanjaya pencegahan rasuah"] },
  { name: "KWSP (EPF)", type: "government", aliases: ["kwsp", "epf", "kumpulan wang simpanan pekerja"] },
  { name: "PERKESO (SOCSO)", type: "government", aliases: ["perkeso", "socso"] },
  { name: "LHDN (IRB)", type: "government", aliases: ["lhdn", "hasil dalam negeri", "inland revenue board"] },
  { name: "Bank Negara Malaysia", type: "government", aliases: ["bank negara", "bnm"] },
  { name: "JPJ", type: "government", aliases: ["jpj", "jabatan pengangkutan jalan"] },
  { name: "JAKIM", type: "government", aliases: ["jakim"] },
  { name: "KKM (MOH)", type: "government", aliases: ["kkm", "kementerian kesihatan", "health ministry"] },
  { name: "KPM (MOE)", type: "government", aliases: ["kpm", "kementerian pendidikan", "education ministry"] },
  { name: "MCMC (SKMM)", type: "government", aliases: ["mcmc", "skmm", "suruhanjaya komunikasi"] },
  { name: "DBKL", type: "government", aliases: ["dbkl", "dewan bandaraya kuala lumpur"] },
  { name: "MARA", type: "government", aliases: ["mara"] },
  { name: "FELDA", type: "government", aliases: ["felda"] },
  { name: "Parlimen", type: "government", aliases: ["parlimen", "parliament", "dewan rakyat", "dewan negara"] },

  // ── GLCs & major companies ───────────────────────────────────────────
  { name: "Petronas", type: "company", aliases: ["petronas"] },
  { name: "Khazanah Nasional", type: "company", aliases: ["khazanah"] },
  { name: "PNB", type: "company", aliases: ["pnb", "permodalan nasional"] },
  { name: "Maybank", type: "company", aliases: ["maybank"] },
  { name: "CIMB", type: "company", aliases: ["cimb"] },
  { name: "Public Bank", type: "company", aliases: ["public bank"] },
  { name: "Tenaga Nasional", type: "company", aliases: ["tenaga nasional", "tnb"] },
  { name: "Telekom Malaysia", type: "company", aliases: ["telekom malaysia", "unifi"] },
  { name: "Axiata", type: "company", aliases: ["axiata"] },
  { name: "Maxis", type: "company", aliases: ["maxis"] },
  { name: "CelcomDigi", type: "company", aliases: ["celcomdigi", "celcom", "digi"] },
  { name: "AirAsia", type: "company", aliases: ["airasia", "capital a"] },
  { name: "Malaysia Airlines", type: "company", aliases: ["malaysia airlines", "mas airlines"] },
  { name: "Genting", type: "company", aliases: ["genting"] },
  { name: "Sime Darby", type: "company", aliases: ["sime darby"] },
  { name: "Proton", type: "company", aliases: ["proton"] },
  { name: "Perodua", type: "company", aliases: ["perodua"] },
  { name: "Grab", type: "company", aliases: ["grab"] },
  { name: "Shopee", type: "company", aliases: ["shopee"] },
  { name: "Lazada", type: "company", aliases: ["lazada"] },
  { name: "Touch 'n Go", type: "company", aliases: ["touch n go", "touch 'n go", "tng ewallet"] },
  { name: "Prasarana (Rapid KL)", type: "company", aliases: ["prasarana", "rapid kl", "rapidkl"] },

  // ── States & major cities ────────────────────────────────────────────
  { name: "Kuala Lumpur", type: "place", aliases: ["kuala lumpur"] },
  { name: "Putrajaya", type: "place", aliases: ["putrajaya"] },
  { name: "Selangor", type: "place", aliases: ["selangor", "shah alam", "petaling jaya", "klang", "subang"] },
  { name: "Johor", type: "place", aliases: ["johor", "johor bahru"] },
  { name: "Pulau Pinang", type: "place", aliases: ["penang", "pulau pinang", "george town"] },
  { name: "Perak", type: "place", aliases: ["perak", "ipoh"] },
  { name: "Kedah", type: "place", aliases: ["kedah", "alor setar", "langkawi"] },
  { name: "Kelantan", type: "place", aliases: ["kelantan", "kota bharu"] },
  { name: "Terengganu", type: "place", aliases: ["terengganu", "kuala terengganu"] },
  { name: "Pahang", type: "place", aliases: ["pahang", "kuantan", "cameron highlands"] },
  { name: "Negeri Sembilan", type: "place", aliases: ["negeri sembilan", "seremban"] },
  { name: "Melaka", type: "place", aliases: ["melaka", "malacca"] },
  { name: "Perlis", type: "place", aliases: ["perlis", "kangar"] },
  { name: "Sabah", type: "place", aliases: ["sabah", "kota kinabalu", "sandakan", "tawau"] },
  { name: "Sarawak", type: "place", aliases: ["sarawak", "kuching", "miri", "sibu", "bintulu"] },
  { name: "Labuan", type: "place", aliases: ["labuan"] },

  // ── Recurring national issues ────────────────────────────────────────
  { name: "Subsidi / Subsidy", type: "issue", aliases: ["subsidi", "subsidy", "diesel subsidy", "ron95"] },
  { name: "SST / Cukai", type: "issue", aliases: ["sst", "cukai jualan", "sales tax", "service tax"] },
  { name: "Ringgit", type: "issue", aliases: ["ringgit"] },
  { name: "Banjir (Floods)", type: "issue", aliases: ["banjir", "flood", "floods"] },
  { name: "Jerebu (Haze)", type: "issue", aliases: ["jerebu", "haze"] },
  { name: "Tol (Tolls)", type: "issue", aliases: ["tol", "toll"] },
  { name: "Halal", type: "issue", aliases: ["halal"] },
  { name: "1MDB", type: "issue", aliases: ["1mdb"] },
  { name: "PTPTN", type: "issue", aliases: ["ptptn"] },
  { name: "STR (Bantuan Tunai)", type: "issue", aliases: ["sumbangan tunai rahmah", "bantuan tunai"] },
  { name: "MM2H", type: "issue", aliases: ["mm2h", "malaysia my second home"] },
  { name: "PADU", type: "issue", aliases: ["padu"] },
  { name: "Harga Barang (Cost of Living)", type: "issue", aliases: ["harga barang", "kos sara hidup", "cost of living"] },
  { name: "Dadah (Drugs)", type: "issue", aliases: ["dadah", "drug bust", "drug trafficking"] },
  { name: "Scam / Penipuan Online", type: "issue", aliases: ["scam", "macau scam", "penipuan dalam talian", "online fraud"] },
];

// Short acronyms that are also ordinary words only count in capitals ("PAS" the party, not "pas"); a few names only count with a capital letter ("Grab", not "grab it").
const UPPERCASE_ONLY = new Set(["pas", "dap", "gps", "grs", "muda", "mca", "mic", "pkr", "mara", "padu", "str", "tol", "sst", "bnm", "kkm", "kpm", "jpj"]);
const CAPITAL_ONLY = new Set(["grab", "digi", "miri", "klang", "subang", "proton", "warisan", "amanah", "bersatu"]);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMPILED = ENTITIES.map((e) => ({
    name: e.name, type: e.type,
    res: e.aliases.map((a) => {
        const body = '(^|[^\\p{L}\\p{N}])(' + esc(UPPERCASE_ONLY.has(a) ? a.toUpperCase() : CAPITAL_ONLY.has(a) ? a[0].toUpperCase() + a.slice(1) : a) + ')(?![\\p{L}\\p{N}])';
        return new RegExp(body, UPPERCASE_ONLY.has(a) || CAPITAL_ONLY.has(a) ? "gu" : "giu");
    }),
}));

/**
 * The directory names found in a text, plus the text with those names blanked out, so the words inside them are not also counted on their own.
 * Returns { found: [{ name, type }], rest }.
 */
export function findEntities(text) {
    let rest = String(text || "");
    const found = [];
    for (const e of COMPILED) {
        let hit = false;
        for (const re of e.res) {
            rest = rest.replace(re, (m, pre) => { hit = true; return pre + " ".repeat(m.length - pre.length); });
        }
        if (hit) found.push({ name: e.name, type: e.type });
    }
    return { found, rest };
}
