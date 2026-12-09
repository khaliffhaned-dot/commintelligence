// One HTML-escaping helper for the whole front end.
//
// Most screens in this app build markup as strings and assign it to innerHTML, so every piece of data that reaches a template literal —
// outlet names, user-entered labels, AI-written summaries — must pass through escapeHtml first. The rule is identical everywhere
// (the five XML-significant characters), but until now each module carried its own copy of it. New code imports this one; the copies
// in badges.ts, command-palette.ts and outlet-mark.ts were folded in here.
//
// What this does NOT do: escape inside attribute values written with no quotes, inside `style`/`href` URLs, or inside <script>/
// <style> blocks. Escape at the point of interpolation into quoted text nodes and quoted attributes, never after building markup.

/** Escape the five XML-significant characters for safe interpolation into HTML text and quoted attribute values. */
export function escapeHtml(s: unknown): string {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/** Alias kept short because almost every view file uses it on nearly every line. */
export const esc = escapeHtml;
