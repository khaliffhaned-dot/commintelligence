// The third-party libraries the signed-in app uses (maps, charts, PDF export). The landing page needs none of them, so they are fetched when someone
// opens the app, not on every visit to the landing page: about 590 KiB of script and a render-blocking stylesheet fewer to load there.
// Each keeps the integrity hash it had in index.html.

type Lib = { kind: 'css' | 'js'; src: string; integrity?: string; crossorigin?: string; referrerpolicy?: string };

const LIBS: Lib[] = [
    { kind: 'css', src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=', crossorigin: '' },
    { kind: 'js', src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=', crossorigin: '' },
    { kind: 'js', src: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', crossorigin: 'anonymous', referrerpolicy: 'no-referrer' },
    { kind: 'js', src: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', crossorigin: 'anonymous', referrerpolicy: 'no-referrer' },
    { kind: 'js', src: 'https://cdn.jsdelivr.net/npm/apexcharts' },
];

let started: Promise<void> | null = null;

function add(lib: Lib): Promise<void> {
    return new Promise((resolve) => {
        const el: HTMLLinkElement | HTMLScriptElement = lib.kind === 'css' ? document.createElement('link') : document.createElement('script');
        if (el instanceof HTMLLinkElement) { el.rel = 'stylesheet'; el.href = lib.src; } else { el.async = true; el.src = lib.src; }
        if (lib.integrity) el.integrity = lib.integrity;
        if (lib.crossorigin !== undefined) el.crossOrigin = lib.crossorigin;
        if (lib.referrerpolicy) el.referrerPolicy = lib.referrerpolicy as ReferrerPolicy;
        el.onload = () => resolve();
        el.onerror = () => resolve(); // a blocked CDN must not stop the app: the screens that need the library say it has not loaded
        document.head.appendChild(el);
    });
}

/** Start fetching the libraries (once). The promise settles when all have loaded or failed, or after `maxMs`, whichever is first. */
export function loadAppLibs(maxMs = 8000): Promise<void> {
    if (!started) started = Promise.all(LIBS.map(add)).then(() => undefined);
    return Promise.race([started, new Promise<void>((r) => setTimeout(r, maxMs))]);
}
