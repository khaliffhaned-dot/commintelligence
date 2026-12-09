// The briefing's coverage map in 3D: one tilted map of the whole country with extruded buildings. Choosing a region flies into its main city.
//
// The map shows Peninsular Malaysia and Borneo together, as they are, with a circle on every region (bigger means more articles, teal leans
// positive, vermilion negative). Choosing a circle opens that region's headlines and flies into its main city, where the buildings stand up
// in 3D; closing the popup, or "Back", flies out again to the whole country.
//
// The map is MapLibre GL with OpenFreeMap vector tiles (OpenStreetMap data, no API key). The library is loaded only when the dashboard is
// opened. If the browser cannot draw WebGL, the map says so and lists the regions instead, so nothing is lost.

// MapLibre finds its web worker by building a path next to its own file, which a bundler cannot see, so it is handed the worker's address
// here. The worker is one self-contained file; Vite copies it into the build and gives the address back.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

export interface RegionRow { name: string; lat: number; lng: number; total: number; tagged: number; pos: number; neg: number; latest?: unknown[] }
export interface Pane { id: string; bounds: [[number, number], [number, number]]; belongs: (lng: number) => boolean } // bounds are [west, south], [east, north]

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/** The one host the map talks to (styles, tiles, fonts, sprites): the Content-Security-Policy allows exactly this. */
export const TILE_HOST = 'https://tiles.openfreemap.org';

export const PANES: Pane[] = [
    // the whole country in one frame: from the west of the Peninsula to the east of Sabah
    { id: 'dash-region-map', bounds: [[99.3, 0.6], [119.5, 7.6]], belongs: () => true },
];

/** The main city of each region, where the 3D view lands. */
export const CITY_VIEW: Record<string, { city: string; lng: number; lat: number }> = {
    'Kuala Lumpur': { city: 'Kuala Lumpur', lng: 101.7112, lat: 3.1579 },
    Selangor: { city: 'Shah Alam', lng: 101.5183, lat: 3.0738 },
    Putrajaya: { city: 'Putrajaya', lng: 101.6964, lat: 2.9264 },
    'Pulau Pinang': { city: 'George Town', lng: 100.3288, lat: 5.4141 },
    Johor: { city: 'Johor Bahru', lng: 103.7578, lat: 1.4655 },
    Perak: { city: 'Ipoh', lng: 101.0901, lat: 4.5975 },
    Kedah: { city: 'Alor Setar', lng: 100.3678, lat: 6.1248 },
    Kelantan: { city: 'Kota Bharu', lng: 102.2381, lat: 6.1254 },
    Terengganu: { city: 'Kuala Terengganu', lng: 103.137, lat: 5.3296 },
    Pahang: { city: 'Kuantan', lng: 103.326, lat: 3.8077 },
    'Negeri Sembilan': { city: 'Seremban', lng: 101.9378, lat: 2.7259 },
    Melaka: { city: 'Melaka', lng: 102.2501, lat: 2.1896 },
    Perlis: { city: 'Kangar', lng: 100.1986, lat: 6.4414 },
    Sabah: { city: 'Kota Kinabalu', lng: 116.0735, lat: 5.9804 },
    Sarawak: { city: 'Kuching', lng: 110.3593, lat: 1.5535 },
    Labuan: { city: 'Labuan', lng: 115.2308, lat: 5.2831 },
};

/** Where to fly for a region: its main city when known, otherwise the region's own point. */
export function cityFor(r: Pick<RegionRow, 'name' | 'lat' | 'lng'>): { city: string; lng: number; lat: number } {
    return CITY_VIEW[r.name] || { city: r.name, lng: r.lng, lat: r.lat };
}

/** Diameter in pixels of a region's circle: the area follows the article count, between 16 and 46. */
export function circleSize(total: number, max: number): number {
    return Math.round(16 + Math.sqrt(Math.max(0, total) / Math.max(1, max)) * 30);
}

/** The views, written once: the tilt over the country, and the closer, steeper one over a city. */
export const COUNTRY_VIEW = { pitch: 42, bearing: 0 };
export const CITY_CAMERA = { zoom: 15.1, pitch: 63, bearing: -28, duration: 2600 };

export interface MountOptions {
    rows: RegionRow[];
    spotHtml: (r: RegionRow, net: number | null) => string;
    colorFor: (net: number | null) => string;
}

/** Draws both panes. Resolves with the maps (so the page can resize them); never throws. */
export async function mountCityMaps(opts: MountOptions): Promise<any[]> {
    const present = PANES.filter((p) => document.getElementById(p.id));
    if (!present.length) return [];
    const old = (window as any).__dashMaps as any[] | undefined;
    if (old) old.forEach((m) => { try { m.remove(); } catch { /* already gone */ } });
    const maps: any[] = [];
    (window as any).__dashMaps = maps;

    let maplibregl: any;
    try {
        maplibregl = await import('maplibre-gl');
        maplibregl.setWorkerUrl(workerUrl);
        await import('maplibre-gl/dist/maplibre-gl.css');
    } catch (e) { console.error('city map: the map library did not load', e); return fallback(present, opts, 'load'); }

    const max = Math.max(1, ...opts.rows.map((r) => r.total || 0));
    for (const pane of present) {
        const el = document.getElementById(pane.id) as HTMLElement;
        el.replaceChildren();
        let map: any;
        try {
            map = new maplibregl.Map({
                container: el, style: STYLE_URL, bounds: pane.bounds, fitBoundsOptions: { padding: 12 },
                pitch: COUNTRY_VIEW.pitch, bearing: COUNTRY_VIEW.bearing, maxPitch: 75, attributionControl: false,
                cooperativeGestures: true, // scrolling the page does not zoom the map; two fingers or ctrl+scroll does
            });
        } catch (e) {
            // MapLibre 6 needs WebGL 2 and says so in the message; any other failure to start is reported on its own
            console.error('city map: the map could not start', e);
            return fallback(present, opts, /webgl/i.test(String((e as Error)?.message ?? e)) ? 'webgl' : 'start');
        }
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
        // Start collapsed to the "i" button (the credit stays one tap away, as the map licences require).
        const collapseCredit = () => el.querySelectorAll('.maplibregl-ctrl-attrib').forEach((c) => { c.classList.remove('maplibregl-compact-show'); c.removeAttribute('open'); });
        map.once('load', collapseCredit); setTimeout(collapseCredit, 600);
        map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
        maps.push(map);

        // "Back" appears only while a city is open
        const back = document.createElement('button');
        back.type = 'button'; back.className = 'city-back'; back.hidden = true; back.textContent = '← Back to Malaysia';
        el.appendChild(back);
        let popup: any = null;
        const fitCountry = () => { back.hidden = true; map.fitBounds(pane.bounds, { padding: 12, pitch: COUNTRY_VIEW.pitch, bearing: COUNTRY_VIEW.bearing, duration: 1800 }); };
        back.addEventListener('click', () => { popup?.remove(); fitCountry(); });

        opts.rows.filter((r) => r.total && r.lat && r.lng && pane.belongs(r.lng)).forEach((r) => {
            const net = r.tagged ? Math.round(((r.pos - r.neg) / r.tagged) * 100) : null;
            const size = circleSize(r.total, max);
            const dot = document.createElement('button');
            dot.type = 'button'; dot.className = 'city-dot';
            dot.style.cssText = `width:${size}px;height:${size}px;background:${opts.colorFor(net)}`;
            dot.setAttribute('aria-label', `${r.name}: ${r.total} article${r.total === 1 ? '' : 's'} in the last 7 days. Open the headlines and fly to ${cityFor(r).city}.`);
            dot.title = `${r.name} · ${r.total}`;
            new maplibregl.Marker({ element: dot }).setLngLat([r.lng, r.lat]).addTo(map);
            dot.addEventListener('click', (e) => {
                e.stopPropagation();
                const c = cityFor(r);
                popup?.remove();
                back.hidden = false;
                map.flyTo({ center: [c.lng, c.lat], ...CITY_CAMERA, essential: false });
                // the popup waits for the camera, so the headlines open over the city they are about
                map.once('moveend', () => {
                    popup = new maplibregl.Popup({ maxWidth: '300px', className: 'map-spot', offset: 14, closeOnMove: false })
                        .setLngLat([c.lng, c.lat]).setHTML(opts.spotHtml(r, net)).addTo(map);
                    popup.on('close', () => { if (!back.hidden) fitCountry(); });
                });
            });
        });
    }
    return maps;
}

/** Why the map is not drawn: the library did not load, the browser has no WebGL 2, or the map failed to start for another reason. */
export type FallbackReason = 'load' | 'webgl' | 'start';
export const FALLBACK_TEXT: Record<FallbackReason, string> = {
    load: 'The 3D map could not be loaded, usually a dropped connection or a page left open across an update. Try again, or reload the page. The same figures, by region:',
    webgl: 'The 3D map needs WebGL 2, which this browser or device does not provide or has turned off (for example, hardware acceleration is off). The same figures, by region:',
    start: 'The 3D map could not start in this browser. The same figures, by region:',
};

/** The map cannot be drawn: it lists the regions with their counts, the same figures the circles carry, and says why. */
function fallback(panes: Pane[], opts: MountOptions, why: FallbackReason): any[] {
    for (const pane of panes) {
        const el = document.getElementById(pane.id);
        if (!el) continue;
        const rows = opts.rows.filter((r) => r.total && pane.belongs(r.lng)).sort((a, b) => b.total - a.total);
        const box = document.createElement('div');
        box.className = 'city-fallback';
        const p = document.createElement('p');
        p.textContent = FALLBACK_TEXT[why];
        const ul = document.createElement('ul');
        for (const r of rows) { const li = document.createElement('li'); li.textContent = `${r.name}: ${r.total} article${r.total === 1 ? '' : 's'}`; ul.appendChild(li); }
        box.append(p);
        if (why !== 'webgl') { // a retry can only help when the browser is able to draw the map
            const retry = document.createElement('button');
            retry.type = 'button'; retry.className = 'btn btn-outline btn-sm'; retry.textContent = 'Try again';
            retry.addEventListener('click', () => { void mountCityMaps(opts); });
            box.append(retry);
        }
        box.append(ul);
        el.replaceChildren(box);
    }
    return [];
}
