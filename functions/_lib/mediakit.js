// Newsroom media kit: the rules shared by the signed-in API (functions/api/media-kit.js) and the public newsroom (functions/n/[[path]].js).
// Files live in R2 (binding REPORTS) under "<orgId>/media/<id>"; the media_files table (migrations/0044_media_kit.sql) describes them.
import { sniffImageMime, isPdf } from './imagetype.js';

// 8 MB a file: the API refuses any request over 8 MiB before reading it (functions/api/_middleware.js), and the upload's form wrapping
// needs a little room on top of the file itself.
export const MEDIA_LIMITS = { fileBytes: 8_000_000, orgBytes: 200_000_000, files: 100, name: 120, caption: 300 };

/** What a media kit accepts, by real type: the extensions a name may carry, and whether a browser may show it inline. */
export const MEDIA_TYPES = {
    'image/jpeg': { ext: ['jpg', 'jpeg'], inline: true, label: 'JPEG image' },
    'image/png': { ext: ['png'], inline: true, label: 'PNG image' },
    'image/webp': { ext: ['webp'], inline: true, label: 'WebP image' },
    // SVG can carry script, so it is only ever a download, never shown inline from our origin.
    'image/svg+xml': { ext: ['svg'], inline: false, label: 'SVG image' },
    'application/pdf': { ext: ['pdf'], inline: false, label: 'PDF document' },
};

export const mediaKey = (orgId, id) => `${orgId}/media/${id}`;

/** The real type of an upload, from its bytes. null when it is not one of the accepted kinds (whatever the name or browser said). */
export function sniffMediaType(bytes) {
    if (isPdf(bytes)) return 'application/pdf';
    const img = sniffImageMime(bytes);
    return img && MEDIA_TYPES[img] ? img : null;
}

const extOf = (name) => { const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };

/**
 * A safe download name for a file of `type`: no path, no control or quote characters, at most 120 characters, and an extension that
 * matches the real type. Returns { name } or { error } when the name claims a different kind of file (a renamed file).
 */
export function cleanFileName(raw, type) {
    const spec = MEDIA_TYPES[type];
    let base = String(raw ?? '').split(/[\\/]/).pop().normalize('NFC').replace(/[\u0000-\u001f\u007f"<>|*?:;]+/g, '').replace(/\s+/g, ' ').trim();
    const ext = extOf(base);
    if (ext && !spec.ext.includes(ext) && Object.values(MEDIA_TYPES).some((t) => t.ext.includes(ext)) || ['html', 'htm', 'js', 'exe', 'xhtml', 'xml', 'php'].includes(ext)) {
        return { error: `This file is named .${ext} but it is really a ${spec.label}. Rename it, or upload the right file.` };
    }
    if (ext && spec.ext.includes(ext)) base = base.slice(0, -(ext.length + 1));
    base = base.replace(/^\.+/, '').slice(0, MEDIA_LIMITS.name - 6).trim() || 'file';
    return { name: `${base}.${spec.ext.includes(ext) ? ext : spec.ext[0]}` };
}

export const cleanCaption = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MEDIA_LIMITS.caption);

/** Hex SHA-256 of the bytes. */
export async function sha256Hex(bytes) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The response headers for serving a media file. `isPublic` chooses the cache policy (public newsroom vs. the signed-in app). */
export function mediaHeaders(file, { isPublic }) {
    const spec = MEDIA_TYPES[file.content_type] || { inline: false };
    const ascii = file.file_name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return {
        'Content-Type': file.content_type,
        'Content-Disposition': `${spec.inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'cross-origin', // journalists' tools and CMSs may fetch a press photo from another site
        'Cache-Control': isPublic ? 'public, max-age=3600' : 'private, max-age=600',
        ETag: `"${file.sha256}"`,
    };
}

/** "1.4 MB", "820 KB" */
export function formatBytes(n) {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')} MB`;
    if (n >= 1000) return `${Math.round(n / 1000)} KB`;
    return `${n} bytes`;
}
