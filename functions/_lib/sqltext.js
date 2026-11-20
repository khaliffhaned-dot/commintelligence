// Text matching in SQL that works on Cloudflare D1.
//
// D1 (SQLite) refuses a LIKE pattern longer than 50 bytes ("LIKE or GLOB pattern too complex"), so a search for a long
// organisation name cannot use LIKE '%name%'. INSTR has no such limit and needs no wildcard escaping.
//
// SQLite's LOWER() only changes ASCII letters, so the search term is lower-cased the same way (ASCII only). That makes
// "MAYBANK" and "Maybank" match each other, while letters outside ASCII must match as written, exactly as before.

export const asciiLower = (s) => String(s).replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** SQL for "column contains any of these terms", plus its bound values. */
export function containsAny(column, terms) {
    if (!terms.length) return { clause: '0', args: [] }; // nothing to look for matches nothing (an empty () is a SQL error)
    return { clause: `(${terms.map(() => `INSTR(LOWER(${column}), ?) > 0`).join(' OR ')})`, args: terms.map(asciiLower) };
}
