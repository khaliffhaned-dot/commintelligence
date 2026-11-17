// Shared helpers for the outreach module (media list + pitch tracker).
import { json } from './intel.js';

export { json };
export const PITCH_STATUSES = ['Drafted', 'Sent', 'Replied', 'Covered', 'Declined'];
export const validEmailOrEmpty = (e) => !e || (e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

/** Returns a normalised http(s) URL string, or null when the value is not a usable web address. */
export function cleanUrl(value) {
    const v = String(value || '').trim();
    if (!v) return null;
    try {
        const u = new URL(v);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        return u.toString().slice(0, 1000);
    } catch { return null; }
}

/** Parses 'YYYY-MM-DD' (or unix seconds) into unix seconds; null for empty; undefined for invalid. */
export function parseDay(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value);
    const t = Date.parse(String(value));
    return Number.isNaN(t) ? undefined : Math.floor(t / 1000);
}
