// Draws the app icon (a white "P" on PRVAIL red) with no dependencies and writes PNGs. Run: node scripts/make-icons.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';

const RED = [198, 40, 40], WHITE = [255, 255, 255];
/** Is (x, y) inside the letter P? Coordinates are 0..1 across the icon's safe area. */
function inP(x, y) {
    const stem = x >= 0.30 && x <= 0.42 && y >= 0.22 && y <= 0.78;
    const cx = 0.52, cy = 0.395, R = 0.175, r = 0.095;
    const outer = y >= cy - R && y <= cy + R && (x <= cx ? x >= 0.30 : Math.hypot(x - cx, y - cy) <= R);
    const inner = y >= cy - r && y <= cy + r && (x <= cx ? x >= 0.42 : Math.hypot(x - cx, y - cy) <= r);
    return stem || (outer && !inner);
}
function png(size, maskable) {
    const pad = maskable ? 0.0 : 0.0, radius = maskable ? 0 : 0.2, S = 3, raw = Buffer.alloc(size * (size * 4 + 1));
    for (let py = 0; py < size; py++) {
        raw[py * (size * 4 + 1)] = 0;
        for (let px = 0; px < size; px++) {
            let r = 0, g = 0, b = 0, a = 0;
            for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
                const x = (px + (sx + 0.5) / S) / size, y = (py + (sy + 0.5) / S) / size;
                // rounded square background (a full square when maskable: the OS crops it)
                const dx = Math.max(Math.abs(x - 0.5) - (0.5 - radius), 0), dy = Math.max(Math.abs(y - 0.5) - (0.5 - radius), 0);
                if (Math.hypot(dx, dy) > radius + 1e-9 && radius > 0) continue;
                // the letter, scaled into the middle 80% when maskable so a circular crop never touches it
                const k = maskable ? 0.8 : 1, lx = (x - 0.5) / k + 0.5, ly = (y - 0.5) / k + 0.5;
                const c = inP(lx, ly) ? WHITE : RED;
                r += c[0]; g += c[1]; b += c[2]; a += 255;
            }
            const n = S * S, o = py * (size * 4 + 1) + 1 + px * 4;
            if (a === 0) { raw[o] = raw[o + 1] = raw[o + 2] = raw[o + 3] = 0; continue; }
            const cnt = a / 255;
            raw[o] = Math.round(r / cnt); raw[o + 1] = Math.round(g / cnt); raw[o + 2] = Math.round(b / cnt); raw[o + 3] = Math.round(a / n);
        }
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.mkdirSync(new URL('../public/icons/', import.meta.url), { recursive: true });
for (const [name, size, mask] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true], ['apple-touch-icon.png', 180, true]]) fs.writeFileSync(new URL('../public/icons/' + name, import.meta.url), png(size, mask));
console.log('icons written');
