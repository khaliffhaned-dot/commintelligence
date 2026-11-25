// Draws the PRVAIL "V" (yellow to orange on near-black) with no dependencies: favicon.svg for the browser tab and the PNG icons for the manifest and iOS. Run: node scripts/make-icons.mjs
// sampled 4x4 per pixel and written as PNG with zlib.
import fs from 'node:fs';
import zlib from 'node:zlib';
const out = new URL('../public/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const BG = [17, 17, 17], FG0 = [253, 224, 71], FG1 = [249, 115, 22]; // yellow at the top of the V, orange at the bottom
const V = [[14, 16], [24, 16], [32, 40], [40, 16], [50, 16], [36, 50], [28, 50]]; // on a 64 grid

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="PRVAiL"><rect width="64" height="64" rx="14" fill="#111111"/><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE047"/><stop offset="1" stop-color="#F97316"/></linearGradient></defs><polygon points="${V.map((p) => p.join(',')).join(' ')}" fill="url(#g)"/></svg>\n`;
fs.writeFileSync(out + 'favicon.svg', svg);

const inside = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const inRound = (x, y, r) => { const cx = Math.min(Math.max(x, r), 64 - r), cy = Math.min(Math.max(y, r), 64 - r); return (x - cx) ** 2 + (y - cy) ** 2 <= r * r; };

function png(size, { rounded, scale }) {
    const raw = Buffer.alloc((size * 4 + 1) * size);
    const SS = 4, cx = 32, cy = 33; // the V's centre
    const poly = V.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale]);
    for (let py = 0; py < size; py++) {
        raw[py * (size * 4 + 1)] = 0;
        for (let px = 0; px < size; px++) {
            let a = 0, f = 0;
            for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
                const x = ((px + (sx + 0.5) / SS) / size) * 64, y = ((py + (sy + 0.5) / SS) / size) * 64;
                if (!rounded || inRound(x, y, 14)) { a++; if (inside(poly, x, y)) f++; }
            }
            const n = SS * SS, o = py * (size * 4 + 1) + 1 + px * 4;
            const bgw = a - f, alpha = a / n;
            const top = cy + (16 - cy) * scale, t = Math.min(1, Math.max(0, ((py + 0.5) / size * 64 - top) / (34 * scale)));
            for (let k = 0; k < 3; k++) raw[o + k] = a ? Math.round((BG[k] * bgw + (FG0[k] + (FG1[k] - FG0[k]) * t) * f) / a) : 0;
            raw[o + 3] = Math.round(alpha * 255);
        }
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

fs.writeFileSync(out + 'icons/icon-192.png', png(192, { rounded: true, scale: 1 }));
fs.writeFileSync(out + 'icons/icon-512.png', png(512, { rounded: true, scale: 1 }));
fs.writeFileSync(out + 'icons/icon-maskable-512.png', png(512, { rounded: false, scale: 0.7 })); // full bleed, the V inside the safe zone
fs.writeFileSync(out + 'icons/apple-touch-icon.png', png(180, { rounded: false, scale: 0.8 }));
console.log('icons written');
