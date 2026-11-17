// CSV reading for the media list import. Plain RFC 4180 rules plus what spreadsheets and media databases actually produce:
// a byte-order mark, ; or tab as the separator, Windows line endings, quoted fields with commas and line breaks inside.

export const MAX_CSV_CHARS = 500 * 1024;
export const MAX_CSV_ROWS = 1000;

/** Picks the separator that appears most in the header line (outside quotes): comma, semicolon or tab. */
function detectDelimiter(text) {
    const firstLine = text.split(/\r\n|\n|\r/, 1)[0] || '';
    let inQuotes = false;
    const counts = { ',': 0, ';': 0, '\t': 0 };
    for (const ch of firstLine) {
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && counts[ch] !== undefined) counts[ch]++;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
}

/** Parses CSV text into rows of cells. Returns { rows } or { error }. Completely empty rows are dropped. */
export function parseCsv(input) {
    let text = String(input ?? '');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (!text.trim()) return { error: 'The file is empty.' };
    const delimiter = detectDelimiter(text);
    const rows = [];
    let row = [], cell = '', inQuotes = false, i = 0, sawQuoteInCell = false;
    const endCell = () => { row.push(cell); cell = ''; sawQuoteInCell = false; };
    const endRow = () => { endCell(); if (row.some((c) => c.trim() !== '')) rows.push(row); row = []; };
    while (i < text.length) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
                inQuotes = false; i++; continue;
            }
            cell += ch; i++; continue;
        }
        if (ch === '"' && cell === '' && !sawQuoteInCell) { inQuotes = true; sawQuoteInCell = true; i++; continue; }
        if (ch === delimiter) { endCell(); i++; continue; }
        if (ch === '\r') { endRow(); i += text[i + 1] === '\n' ? 2 : 1; continue; }
        if (ch === '\n') { endRow(); i++; continue; }
        cell += ch; i++;
    }
    if (inQuotes) return { error: 'A quoted value is never closed. Check the file for a stray quotation mark.' };
    if (cell !== '' || row.length) endRow();
    return { rows, delimiter };
}

const SYNONYMS = {
    name: ['name', 'full name', 'fullname', 'contact', 'contact name', 'journalist', 'journalist name', 'editor', 'reporter', 'nama'],
    first: ['first name', 'firstname', 'given name', 'forename'],
    last: ['last name', 'lastname', 'surname', 'family name'],
    outlet: ['outlet', 'media outlet', 'publication', 'media', 'organisation', 'organization', 'company', 'newspaper', 'title of outlet', 'media house'],
    email: ['email', 'e mail', 'email address', 'e mail address', 'mail', 'emel'], // hyphens are turned into spaces before matching
    beat: ['beat', 'section', 'topic', 'topics', 'desk', 'coverage', 'sector', 'focus', 'covers'],
    notes: ['notes', 'note', 'remarks', 'comment', 'comments'],
};
const norm = (s) => String(s).toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Finds which column holds what, from the header row. Returns { cols, labels, ignored } or { error }. */
export function mapColumns(header) {
    const cols = {}, labels = {}, ignored = [];
    header.forEach((h, idx) => {
        const key = Object.keys(SYNONYMS).find((k) => SYNONYMS[k].includes(norm(h)));
        if (key && cols[key] === undefined) { cols[key] = idx; labels[key] = String(h).trim(); }
        else if (String(h).trim()) ignored.push(String(h).trim().slice(0, 40));
    });
    if (cols.name === undefined && cols.first === undefined && cols.last === undefined) {
        return { error: 'The first row must name the columns, and one of them must be the contact name (for example: name, outlet, email, beat, notes).' };
    }
    return { cols, labels, ignored };
}

/** Turns parsed rows into contact records. `row` is the line number in the file (the header is line 1). */
export function rowsToContacts(rows) {
    if (rows.length < 2) return { error: 'The file needs a header row and at least one contact.' };
    if (rows.length - 1 > MAX_CSV_ROWS) return { error: `The file has more than ${MAX_CSV_ROWS} contacts. Split it into smaller files.` };
    const m = mapColumns(rows[0]);
    if (m.error) return m;
    const cell = (r, k) => (m.cols[k] === undefined ? '' : String(r[m.cols[k]] ?? '').trim());
    const records = rows.slice(1).map((r, i) => {
        const name = cell(r, 'name') || [cell(r, 'first'), cell(r, 'last')].filter(Boolean).join(' ');
        return { row: i + 2, name, outlet: cell(r, 'outlet'), email: cell(r, 'email').toLowerCase(), beat: cell(r, 'beat'), notes: cell(r, 'notes') };
    });
    return { records, labels: m.labels, ignored: m.ignored };
}
