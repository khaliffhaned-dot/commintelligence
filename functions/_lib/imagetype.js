// What kind of image a file really is, from its first bytes. The type a browser or caller declares is a claim, and is often missing or wrong
// (phones, drag-and-drop, "application/octet-stream"), so both the upload check and the image loader look at the bytes themselves.

const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, Math.min(to, b.length)));

/** The MIME type of the image these bytes start with, or null when they are not a recognisable image. */
export function sniffImageMime(bytes) {
    if (!bytes || bytes.length < 4) return null;
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (ascii(bytes, 0, 4) === 'GIF8') return 'image/gif';
    if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
    if ((ascii(bytes, 0, 2) === 'II' && bytes[2] === 0x2a && bytes[3] === 0) || (ascii(bytes, 0, 2) === 'MM' && bytes[2] === 0 && bytes[3] === 0x2a)) return 'image/tiff';
    if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'image/x-icon';
    if (bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp') {
        const brand = ascii(bytes, 8, 12);
        if (brand === 'avif' || brand === 'avis') return 'image/avif';
        if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'].includes(brand)) return 'image/heic';
    }
    const head = ascii(bytes, 0, 600).trimStart().toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
    return null;
}

/** The formats the review models can be expected to read. Anything else is still checked for provenance data, just not looked at. */
export const MODEL_READABLE = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Whether these bytes are a PDF document: the "%PDF-" signature at the very start (what every PDF writer emits). */
export function isPdf(bytes) {
    return !!bytes && bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}
