import './amec/amec.css';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { paginate, contents, reportReference, formatStamp, reportFileName, blockNodes, packPages, rowGroups, unionRect } from './report-layout';
import { buildInvite, AUDIENCES as INVITE_AUDIENCES, CHANNELS as INVITE_CHANNELS } from './invite-messages';
import { buildBriefingPdf, buildClaimPdf, buildClipPdf, buildCoveragePdf, buildCampaignPdf, buildImagePdf, buildResearchPdf, decodeEntities, type BriefingModel, type ClaimModel, type CoverageModel, type ResearchModel } from './report-briefing';
/** The last Image Analysis result, for its PDF. */
let lastVisual: (ImageReport & { imageUrl: string }) | null = null;
import { IMAGE_ANALYSIS_PROMPT, normaliseImageReport, plainText, plainList, type ImageReport } from './image-report';
import { verifyCredentials } from './c2pa-verify';
import { initLanding } from './landing';
import { LOGO_PNG, LOGO_RATIO } from './pdf-logo';
import { initNewsTicker } from './news-ticker';
import { translateHeadline } from './ai-actions';
import { initCtaParticles } from './cta-particles';
import { loadAppLibs } from './app-libs';
import { initAppA11y } from './app-a11y';
import { initModules } from './modules';
import { ModuleTabs } from './src/ui/ModuleTabs';
import { Marketing } from './src/screens/Marketing';
import { Methodology } from './src/screens/Methodology';
import { NewsSources } from './src/screens/NewsSources';
import { Assistant } from './src/screens/Assistant';
import { initModulesSelector } from './modules-selector';
import { initBottomTabs } from './bottom-tabs';
import { initWorkspaceUi } from './workspace-ui';
import { initTopbar } from './topbar';
import { initMediaFallbacks } from './media-preview';
import { renderKeysCard, renderSpikesCard } from './settings-cards';
import { renderCasesView } from './cases-view';
import { renderMarketingView as renderMarketingInsightsView, type MarketingTab } from './marketing-view';
import { renderClippingsView } from './clippings-view';
import { renderAttentionView } from './attention-view';
import { renderR3View } from './r3-view';
import { openEvidence as openEvidenceDrawer, openActionDrawer } from './evidence-drawer';
import { langOf, LANG_LABEL } from './lang-guess';
import { outletMark, initOutletMarks } from './outlet-mark';
import { mountCityMaps } from './city-map';
import { initAccess } from './access';
import { initInstall } from './install-app';
import { initVoice } from './voice-input';
import { initTableSort } from './table-sort';
import { initCommandPalette, type Command } from './command-palette';
import { funnel as engageFunnel, boardColumns as engageBoardColumns, attentionItems as engageAttention, nextStatus as engageNextStatus, defaultFollowup as engageDefaultFollowup, pitchEmail as engagePitchEmail, followUpEmail as engageFollowUpEmail, suggestContacts as engageSuggest, cleanPlan as engageCleanPlan, campaignRollup as engageCampaigns, campaignKey as engageCampaignKey } from './engage';
import { initMobileNav } from './mobile-nav';
import { MEDIA_DIRECTORY, OUTLET_TYPES, OUTLET_LANGUAGES, filterDirectory, directoryCsv } from './media-directory';
import { OBJECTIVE_TEMPLATES, measureSteps, nextStep as measureNext, progress as measureProgress, shortFingerprint } from './measure-guide';
import { extractWav, extractFrames, isVideoFile, MAX_UPLOAD_BYTES } from './media-extract';
import { SENTIMENT_MARK as AUDIO_MARK, fmtTime as fmtAudioTime, clampTime as clampAudioTime, seekBy as audioSeekBy, filterMentions as filterAudioMentions, ticks as audioTicks, ribbon as audioRibbon, activeSegment as activeAudioSegment, splitSegment as splitAudioSegment, mentionLabel as audioMentionLabel, type Mention as AudioMention, type Segment as AudioSegment } from './audio-view';
import { COMPOSER_LANGUAGES, COMPOSER_FORMATS, COMPOSER_QUALITIES, langAttr, variantText, tagsFromText, pitchSubject, bannedFromText, examplesFromText, examplesToText } from './composer';
import { estimateBadge, verifiedBadge, unverifiedBadge } from './badges';
import { changePct, sectorTotal, sortSectors, type SectorRow, type SectorSort } from './sector-table';
import { archiveTrendSlot, mountArchiveTrend } from './archive-trend'; // the All-time trend card (coverage archive)
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { ReactNode } from 'react';
import { BriefingDashboard, type BriefingProps } from './src/dashboard/BriefingDashboard';
import { actionsFor, MIN_SECTOR_SAMPLE, type Action } from './dashboard-actions';
import { CAMPAIGN_FILTER_STATUSES, campaignStatusLabel, formatBudget, formatCount, campaignRates, formatRate, validateCampaign, campaignToDraft, campaignBody, type CampaignDraft } from './marketing-campaigns';

/** Renders a React tree into a view container, synchronously, replacing whatever the view showed before (a spinner, an older render).
 *  A fresh root each time, so charts and maps that the view code mounts by id always start from clean elements. */
const reactRoots = new WeakMap<Element, Root>();
function renderReact(container: HTMLElement, node: ReactNode) {
    reactRoots.get(container)?.unmount();
    container.innerHTML = '';
    const host = document.createElement('div');
    container.appendChild(host);
    const root = createRoot(host);
    reactRoots.set(container, root);
    flushSync(() => root.render(node));
}
import { coverageInsights, deltaText, pointsText, portfolioFlags, portfolioSummary, sortPortfolio, sparkPath, type PortfolioSort } from './coverage-insights';
import { RISK_LABELS, RISK_TOOLTIP, riskFlagText } from './risk-badge';

// --- Auth-aware API client ---
// Every request carries X-Requested-With (the server rejects state-changing calls without it, as CSRF protection).
// A 401 anywhere re-opens the sign-in screen.
/** The label shown for a role. */
const roleLabel = (r: string) => r === 'owner' ? 'Owner' : r === 'viewer' ? 'Viewer' : 'Member';
const authState: { user: any; org: any; role: string | null; onAuthRequired: (() => void) | null; onTrialEnded: (() => void) | null } = { user: null, org: null, role: null, onAuthRequired: null, onTrialEnded: null };

/** Days or hours left on a trial, e.g. "2 days left"; null for a normal account. */
function trialLeft(): string | null {
    const end = authState.org && authState.org.trialEndsAt;
    if (!end) return null;
    const secs = end - Date.now() / 1000;
    if (secs <= 0) return 'ended';
    const h = Math.ceil(secs / 3600);
    return h >= 48 ? Math.ceil(secs / 86400) + ' days left' : h > 1 ? h + ' hours left' : 'under an hour left';
}
/** Loading history uses shared quotas: owners only, and not during a trial. */
const canLoadHistory = () => authState.role === 'owner' && !authState.org?.trialEndsAt;
/** Minutes until the next scheduled news pull (the cron runs on the hour and the half hour). */
const historyNote = () => authState.org?.trialEndsAt ? 'Loading history is not available during a trial.' : 'Ask an organisation owner to load the history.';

window.addEventListener('prvail-auth-required', () => { authState.onAuthRequired?.(); });
async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const send = () => fetch(url, { ...init, headers: { 'X-Requested-With': 'fetch', ...((init.headers as any) || {}) }, credentials: 'same-origin' });
    let res = await send();
    // A read (GET) is safe to repeat: after a passing server error (500, 502, 503, 504), try once more before showing an error. Writes are never repeated.
    if ((init.method || 'GET').toUpperCase() === 'GET' && [500, 502, 503, 504].includes(res.status)) { await new Promise((ok) => setTimeout(ok, 800)); res = await send(); }
    if (res.status === 401 && !url.startsWith('/api/auth/')) authState.onAuthRequired?.();
    if (res.status === 403 && !url.startsWith('/api/auth/')) res.clone().json().then((d: any) => {
        if (d && d.code === 'trial_ended') authState.onTrialEnded?.();
        if (d && d.code === 'read_only') window.dispatchEvent(new CustomEvent('prvail-readonly', { detail: d.error }));
    }).catch(() => { /* not JSON */ });
    return res;
}

/**
 * Shrinks a photo before upload. Phone photos are several MB; the vision model is slow on them (tens of seconds) and large
 * bodies risk timeouts, while 1280px on the long side is plenty for describing content and checking brand safety.
 * Falls back to the original file if the browser cannot decode it.
 */
function prepareImage(file: File, maxSide = 1280): Promise<{ mimeType: string; data: string; url: string }> {
    const readOriginal = () => new Promise<{ mimeType: string; data: string; url: string }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.onload = () => { const url = String(reader.result); resolve({ mimeType: file.type, data: url.split(',')[1] || '', url }); };
        reader.readAsDataURL(file);
    });
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
                const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w; canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error('no canvas');
                ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // JPEG has no transparency
                ctx.drawImage(img, 0, 0, w, h);
                const url = canvas.toDataURL('image/jpeg', 0.85);
                resolve({ mimeType: 'image/jpeg', data: url.split(',')[1], url });
            } catch { readOriginal().then(resolve, reject); }
            finally { URL.revokeObjectURL(objectUrl); }
        };
        img.onerror = () => { URL.revokeObjectURL(objectUrl); readOriginal().then(resolve, reject); };
        img.src = objectUrl;
    });
}

/**
 * Turns a data: URL into a Blob without fetch(). The site's Content-Security-Policy (connect-src 'self') blocks fetch() on data:
 * URLs, which silently broke the image-review copy and logo re-reading.
 */
function dataUrlToBlob(url: string): Blob {
    const m = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(url);
    if (!m) throw new Error('Not a data URL.');
    const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
}

/** Reads an API response as JSON. If the server sent something else (an error page), returns an error message a person can act on. */
async function readApiJson(res: Response): Promise<any> {
    try { return await res.json(); }
    catch { return { error: res.status >= 500 ? 'The server had a problem with that request. Please try again in a moment.' : 'The server sent an unexpected reply. Please reload the page and try again.' }; }
}

// Lets the UI tell the user how many real headlines an AI draft was grounded in.
const aiNotice: { handler: ((grounded: number) => void) | null } = { handler: null };

/**
 * Calls the Cloudflare Pages Function at /api/ai, which runs Cloudflare Workers AI
 * server-side, forwards the request to the model and returns the parsed JSON object.
 */
async function generateJson(prompt: string, imageParts?: { mimeType: string, data: string }[]): Promise<any> {
    let response: Response;
    try {
        response = await apiFetch('/api/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt, imageParts }),
        });
    } catch (e: any) {
        throw new Error(`Could not reach the AI backend: ${e.message}`);
    }

    let body: any = null;
    try {
        body = await response.json();
    } catch {
        // Non-JSON response (e.g. SPA fallback HTML when the function isn't deployed).
    }
    if (!body) {
        throw new Error(`The AI backend (/api/ai) returned an unexpected response (HTTP ${response.status}). Check that the Pages Function is deployed.`);
    }
    if (body.error) {
        throw new Error(body.error);
    }
    aiNotice.handler?.(typeof body.grounded === 'number' ? body.grounded : 0);
    return escapeAiStrings(body.result);
}

/** A failed AI step, said plainly: what could not be done, the reason the service gave (a limit, a connection problem), and what to do next. */
function aiFailure(what: string, e: any): string {
    const reason = e && e.message ? String(e.message).replace(/\s+/g, ' ').slice(0, 240) : '';
    return `<p class="error-message" role="alert">Could not ${what}.${reason ? ' ' + escapeAiStrings(reason) : ''} Your input is still here: check your connection and try again.</p>`;
}

/**
 * UX pass 2 helpers: one clear way to say loading, empty, and error-with-retry,
 * and one way to link a form error to its field. Keep wording plain.
 */
function stateLoading(msg: string): string {
    const safe = escapeAiStrings(msg);
    return `<div class="state-box state-box--loading" role="status" aria-live="polite"><p>${safe}</p><div class="skeleton-block" aria-hidden="true"><span class="skel skel--title"></span><span class="skel skel--line"></span><span class="skel skel--short"></span><span class="skel skel--kpi"></span><span class="skel skel--card"></span></div></div>`;
}
function stateEmpty(title: string, body: string, actionHtml = ''): string {
    return `<div class="state-box state-box--empty"><h3>${escapeAiStrings(title)}</h3><p>${escapeAiStrings(body)}</p>${actionHtml}</div>`;
}
function stateError(what: string, e: any, retryId = 'state-retry'): string {
    const reason = e && e.message ? String(e.message).replace(/\s+/g, ' ').slice(0, 240) : '';
    return `<div class="state-box state-box--error" role="alert"><h3>Could not ${escapeAiStrings(what)}</h3><p>${reason ? escapeAiStrings(reason) + ' ' : ''}Your work is still here. Check your connection, then try again.</p><p><button type="button" class="btn btn-primary" id="${retryId}">Try again</button></p></div>`;
}
/** Links a field error message to its field: sets the message text, aria-invalid, and aria-describedby, then focuses the field. */
function fieldError(fieldId: string, msgId: string, message: string) {
    const msg = document.getElementById(msgId);
    const field = document.getElementById(fieldId) as HTMLElement | null;
    if (msg) { msg.textContent = message; msg.removeAttribute('hidden'); }
    if (field) {
        field.setAttribute('aria-invalid', 'true');
        const described = field.getAttribute('aria-describedby') || '';
        if (!described.split(/\s+/).includes(msgId)) field.setAttribute('aria-describedby', (described + ' ' + msgId).trim());
        field.focus();
    }
}
/** Clears a field error set by fieldError. */
function clearFieldError(fieldId: string, msgId: string) {
    const msg = document.getElementById(msgId);
    const field = document.getElementById(fieldId) as HTMLElement | null;
    if (msg) msg.textContent = '';
    if (field) {
        field.removeAttribute('aria-invalid');
        const described = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== msgId);
        if (described.length) field.setAttribute('aria-describedby', described.join(' ')); else field.removeAttribute('aria-describedby');
    }
}

/**
 * Model output is untrusted (prompts are grounded in scraped headlines and user-pasted text), and the modules
 * interpolate it into innerHTML templates. HTML-escape every string once here so no module can inject markup.
 */
function escapeAiStrings(v: any): any {
    if (typeof v === 'string') return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
    if (Array.isArray(v)) return v.map(escapeAiStrings);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, escapeAiStrings(x)]));
    return v;
}

declare let L: any;
declare let ApexCharts: any;
declare let html2canvas: any;
declare let jspdf: any;

/**
 * html2canvas 1.4 cannot read the colour() form browsers return for color-mix() styles, and stops with "unsupported color function", so the
 * PDF would not build. In the copy it draws, every such colour is rewritten as plain rgba() (the canvas converts it).
 */
function flattenModernColors(doc: Document, root: HTMLElement | null) {
    if (!root) return;
    const view = doc.defaultView!;
    const cv = document.createElement('canvas'); cv.width = 1; cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    // Every color(...) / oklch(...) / lab(...) in a value becomes the rgba() the canvas resolves it to. (An earlier version had lost the
    // backslashes in this pattern, so it never matched and the PDF still failed.)
    const MODERN = /(?:color|oklch|oklab|lch|lab|hwb)\((?:[^()]|\([^()]*\))*\)/g;
    // Newer browsers keep color(...) as it is when it is put into a canvas fillStyle, so the colour is read back from one painted pixel instead.
    const fix = (v: string) => v.replace(MODERN, (m) => {
        try {
            ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = m; ctx.fillRect(0, 0, 1, 1);
            const d = ctx.getImageData(0, 0, 1, 1).data;
            return `rgba(${d[0]}, ${d[1]}, ${d[2]}, ${Math.round((d[3] / 255) * 1000) / 1000})`;
        } catch { return 'transparent'; }
    });
    const props = ['background-color', 'background-image', 'color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'box-shadow', 'text-shadow', 'text-decoration-color', 'column-rule-color', 'caret-color', 'fill', 'stroke'];
    const needsFix = (v: string) => /(?:color|oklch|oklab|lch|lab|hwb)\(/.test(v);
    [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))].forEach((n) => {
        const cs = view.getComputedStyle(n);
        for (const k of props) {
            const v = cs.getPropertyValue(k);
            // "important" so the fix also beats stylesheet rules marked !important, which an ordinary inline style would not.
            if (v && needsFix(v)) n.style.setProperty(k, fix(v), 'important');
        }
    });
}

interface Client {
    id: string;
    updatedAt?: number;
    restricted?: boolean;
    accessUserIds?: string[];
    name: string;
    industry: string;
    logoUrl?: string;
    website?: string | null;
    homeState?: string | null;
}

// The 13 states and 3 federal territories (same names as the server's functions/_lib/states.js).
const MY_STATES = ['Johor', 'Kedah', 'Kelantan', 'Melaka', 'Negeri Sembilan', 'Pahang', 'Perak', 'Perlis', 'Pulau Pinang', 'Sabah', 'Sarawak', 'Selangor', 'Terengganu', 'Kuala Lumpur', 'Putrajaya', 'Labuan'];
const FEDERAL_TERRITORIES = ['Kuala Lumpur', 'Putrajaya', 'Labuan'];
const stateOptionsHtml = (selected: string | null | undefined, anyLabel: string) => `<option value="">${anyLabel}</option>` + MY_STATES.map(s => `<option value="${s}" ${s === selected ? 'selected' : ''}>${s}${FEDERAL_TERRITORIES.includes(s) ? ' (federal territory)' : ''}</option>`).join('');

// --- Application State ---
const appState = {
    clients: [] as Client[], // Clients will be loaded from persistent storage.
    currentClientId: null as string | null,
    canDeleteClients: false, // only organisation owners can delete clients
    currentClient: null as Client | null,
    latestVerificationResult: null as any | null,
    charts: {} as { [key: string]: any },
    mapInstance: null as any,
    uploadedImageData: null as { mimeType: string, data: string, url: string } | null,
    deepfakeFile: null as File | null, // original file for the authenticity check (never re-encoded)
    isInitialized: false,
    cache: {} as { [key: string]: any }, // Cache for API responses
    signalFeedIntervalId: null as any, // To manage the real-time feed simulation
    modalLogoDataUrl: null as string | null, // Temp storage for logo uploads
};
// The Today screen reads the selected client from here, so its briefing is written for that client.
Object.defineProperty(window, '__prvailClientId', { get: () => appState.currentClientId });



/**
 * Generates initials from a client name.
 * e.g., "Apex Innovations" -> "AI", "Google" -> "G"
 * @param name The full name of the client.
 * @returns A string containing the initials.
 */
function getInitials(name: string): string {
    if (!name) return '';
    const words = name.trim().split(/\s+/).filter(Boolean); // Filter out empty strings from multiple spaces
    if (words.length === 0) return '';
    if (words.length === 1) {
        return words[0].charAt(0).toUpperCase();
    }
    // For names with multiple words, take the first letter of the first and last words.
    return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
}

/**
 * Dynamically updates the SVG lines in the propagation map to connect the nodes correctly.
 * This function is called on view render and window resize to ensure responsiveness.
 */
function updatePropagationLines() {
    const container = document.querySelector('.propagation-map-container');
    // If the container is not in the DOM, do nothing. This handles window resize events for other views.
    if (!container) return;

    const nodes = {
        source: document.getElementById('node-source'),
        amplifier: document.getElementById('node-amplifier'),
        bot: document.getElementById('node-bot'),
        media: document.getElementById('node-media'),
        public: document.getElementById('node-public')
    };

    const lines = {
        'source-amplifier': document.getElementById('line-source-amplifier'),
        'amplifier-bot': document.getElementById('line-amplifier-bot'),
        'amplifier-media': document.getElementById('line-amplifier-media'),
        'bot-public': document.getElementById('line-bot-public')
    };

    const getCenter = (el: HTMLElement | null) => {
        if (!el) return { x: 0, y: 0 };
        // Get position relative to the container, which is the offsetParent
        const x = el.offsetLeft + el.offsetWidth / 2;
        const y = el.offsetTop + el.offsetHeight / 2;
        return { x, y };
    };

    const sourceCenter = getCenter(nodes.source);
    const amplifierCenter = getCenter(nodes.amplifier);
    const botCenter = getCenter(nodes.bot);
    const mediaCenter = getCenter(nodes.media);
    const publicCenter = getCenter(nodes.public);

    const connections = [
        { line: lines['source-amplifier'], from: sourceCenter, to: amplifierCenter },
        { line: lines['amplifier-bot'], from: amplifierCenter, to: botCenter },
        { line: lines['amplifier-media'], from: amplifierCenter, to: mediaCenter },
        { line: lines['bot-public'], from: botCenter, to: publicCenter }
    ];

    connections.forEach(({ line, from, to }) => {
        if (line) {
            line.setAttribute('x1', String(from.x));
            line.setAttribute('y1', String(from.y));
            line.setAttribute('x2', String(to.x));
            line.setAttribute('y2', String(to.y));
        }
    });
}



document.addEventListener('DOMContentLoaded', () => {
    // --- Global Error Handling ---
    // This ensures that any unexpected error in the application
    // is caught and a user-friendly message is displayed.
    function renderErrorBoundary(error: Error) {
        // Show the problem on the screen that is open and leave every other screen alone: replacing the whole main area used to remove the
        // other screens' containers, so one error anywhere broke navigation until the page was reloaded.
        const active = document.querySelector('#main-content .view:not(.view-hidden)') as HTMLElement | null;
        const target = active || document.getElementById('main-content');
        if (target) {
            const msg = String((error && error.message) || 'Unknown error').slice(0, 300).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
            target.innerHTML = `
                <div class="error-boundary-fallback" role="alert">
                    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                    <h3>Something went wrong on this screen.</h3>
                    <p>The other screens still work: choose one from the menu. If this keeps happening, reload the page or contact support.</p>
                    <p class="error-message"><code>${msg}</code></p>
                    <button type="button" class="btn btn-outline" data-boundary-reload>Reload the page</button>
                    <button type="button" class="btn btn-primary" data-boundary-retry>Try this screen again</button>
                </div>
            `;
            target.querySelector('[data-boundary-reload]')?.addEventListener('click', () => location.reload());
            target.querySelector('[data-boundary-retry]')?.addEventListener('click', () => { target.innerHTML = ''; try { const go = (window as any).__prvailSwitchView; if (typeof go === 'function') go(); else location.reload(); } catch { location.reload(); } });
        }
        console.error("Caught unhandled error:", error);
    }

    window.onerror = (message, source, lineno, colno, error) => {
        if (error) renderErrorBoundary(error);
        return true; // Prevents the default browser error handler
    };
    window.onunhandledrejection = (event) => {
        if (event.reason instanceof Error) renderErrorBoundary(event.reason);
    };

    try {
        const landingPage = document.getElementById('landing-page');
        const appContainer = document.getElementById('app-container');

        // --- View Rendering Functions ---
        /**
         * Renders the Insights (Market Intelligence) dashboard.
         */
        /**
         * Initializes the Leaflet map and ApexCharts with API data.
         */
        /**
         * The street basemap. OpenStreetMap's own tiles need no key. (CARTO's free tiles now draw an "API KEY REQUIRED" watermark across every
         * tile.) OpenStreetMap asks for light use only: if this page gets heavy traffic, move to a tile provider you have an account with.
         */
        const streetTiles = () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 18 });

        /**
         * Renders the Verify (Content Verification) view.
         */
        function renderVeritasIntegrityView() {
            const container = document.getElementById('veritas-integrity-view');
            if (!container) return;

            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Risk summary</h2>
                        <p class="text-secondary">AI suggestions for a person to check. Nothing is hidden or reported automatically.</p>
                    </div>
                    <button id="export-vetting-pdf-button" class="btn btn-outline" style="display: none;">Export as PDF</button>
                </div>
                <div class="veritas-grid">
                    <div class="input-panel">
                         <div class="card">
                            <div class="card-body pb-0">
                                <h3>Check a piece of content</h3>
                                <p class="text-secondary">Paste a message to get an AI read on it.</p>
                            </div>
                            <div class="card-body">
                                <textarea id="content-verification-input" class="textarea textarea-bordered w-full" placeholder="Enter content here..."></textarea>${exampleChips('integrity')}
                                <button id="verify-content-button" class="btn btn-primary">Analyze Content</button>
                            </div>
                        </div>
                    </div>
                    <div class="output-panel">
                        <div id="vetting-results-container">
                            <div class="empty-state">
                                <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 12 2 2 4-4"></path><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
                                <h4>Ready to Analyze</h4>
                                <p>Your content verification results will appear here.</p>
                            </div>
                        </div>
                    </div>
                </div>
                <div id="risk-summary" style="margin-top:1.5rem;"></div>
            `;
            renderRiskSummary(document.getElementById('risk-summary') as HTMLElement);

            document.getElementById('verify-content-button')?.addEventListener('click', handleVerifyContent);
            document.getElementById('export-vetting-pdf-button')?.addEventListener('click', () => handleGenericPdfExport(
                'vetting-results-container',
                'export-vetting-pdf-button',
                'Narrative Integrity Report',
                { subtitle: 'Risk review of a piece of content', notes: ['Risk indicators are AI suggestions for a person to review. Nothing has been removed or reported because of them.'] }
            ));
        }
        
        /**
         * Renders the Image Analysis view.
         */
        function renderSignalImageAnalysisView() {
            const container = document.getElementById('signal-image-analysis-view');
            if (!container) return;
            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Image Analysis</h2>
                        <p class="text-secondary">Analyze brand presence and sentiment in visual media.</p>
                    </div>
                    <button id="export-vi-pdf-button" class="btn btn-outline" style="display: none;">Export as PDF</button>
                </div>
                <div class="veritas-grid">
                    <div class="input-panel">
                         <div class="card" id="vi-input-panel">
                            <div class="card-body pb-0">
                                <h3>Image Upload & Analysis</h3>
                                <p class="text-secondary">Upload an image to identify objects and assess context.</p>
                            </div>
                            <div class="card-body">
                                <div id="image-upload-dropzone" class="image-dropzone">
                                    <input type="file" id="image-upload-input" accept="image/*" class="image-dropzone-input" style="display: none;">
                                    <div class="image-dropzone-prompt">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                                        <p><strong>Drag & drop an image here</strong></p>
                                        <p class="text-secondary">or click to browse</p>
                                    </div>
                                </div>
                                <div id="image-preview-container" class="image-preview hidden">
                                    <img id="image-preview-element" src="#" alt="Image preview" />
                                    <button id="image-remove-button" class="btn btn-ghost btn-sm btn-square image-preview__remove-btn" aria-label="Remove image">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                                    </button>
                                </div>
                                <button id="analyze-image-button" class="btn btn-outline" disabled>Analyze again</button>
                            </div>
                        </div>
                    </div>
                    <div class="output-panel">
                        <div id="image-analysis-results-container">
                            <div class="empty-state">
                                 <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                                <h4>Awaiting Image</h4>
                                <p>Upload an image to begin analysis. Results will be displayed here.</p>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            // --- Image Upload Listeners ---
            const dropzone = document.getElementById('image-upload-dropzone');
            const fileInput = document.getElementById('image-upload-input') as HTMLInputElement;
            const previewContainer = document.getElementById('image-preview-container');
            const previewElement = document.getElementById('image-preview-element') as HTMLImageElement;
            const removeButton = document.getElementById('image-remove-button');
            const analyzeButton = document.getElementById('analyze-image-button') as HTMLButtonElement;

            const handleFile = (file: File) => {
                if (file && file.type.startsWith('image/')) {
                    prepareImage(file).then((prepared) => {
                        appState.uploadedImageData = prepared;
                        if (dropzone && previewContainer && previewElement) {
                            previewElement.src = prepared.url;
                            dropzone.classList.add('hidden');
                            previewContainer.classList.remove('hidden');
                            analyzeButton.disabled = false;
                            void handleImageAnalysis(); // straight to the analysis: the prompt box is optional
                        }
                    }).catch((err) => showToast(err.message || 'Could not read that image.', 'error'));
                }
            };

            dropzone?.addEventListener('click', () => fileInput.click());
            dropzone?.addEventListener('dragover', (e) => {
                e.preventDefault();
                dropzone.classList.add('dragover');
            });
            dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
            dropzone?.addEventListener('drop', (e) => {
                e.preventDefault();
                dropzone.classList.remove('dragover');
                if (e.dataTransfer?.files.length) {
                    handleFile(e.dataTransfer.files[0]);
                }
            });
            fileInput.addEventListener('change', () => {
                if (fileInput.files?.length) {
                    handleFile(fileInput.files[0]);
                }
            });
            removeButton?.addEventListener('click', () => {
                if (dropzone && previewContainer) {
                    appState.uploadedImageData = null;
                    fileInput.value = ''; // Reset file input
                    previewContainer.classList.add('hidden');
                    dropzone.classList.remove('hidden');
                    analyzeButton.disabled = true;
                }
            });

            analyzeButton?.addEventListener('click', handleImageAnalysis);
            // Export PDF builds a written report from the result (report-briefing.ts), not a picture of the screen.
            document.getElementById('export-vi-pdf-button')?.addEventListener('click', (ev) => runDataReport(ev.currentTarget as HTMLButtonElement, () => {
                if (!lastVisual) throw new Error('Analyse an image first.');
                const v = lastVisual, now = new Date();
                // The picture is redrawn as a JPEG of at most 1400 px, so any upload type works in the PDF and the file stays small.
                const img = document.querySelector<HTMLImageElement>('#image-analysis-results-container img');
                let image: string | null = null, imageW = 0, imageH = 0;
                if (img && img.naturalWidth) {
                    const sc = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement('canvas');
                    cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
                    const cx = cv.getContext('2d'); if (cx) { cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height); try { image = cv.toDataURL('image/jpeg', 0.85); imageW = cv.width; imageH = cv.height; } catch { image = null; } }
                }
                const client = appState.currentClient?.name || '';
                buildImagePdf(jspdf.jsPDF, { org: authState.org?.name || '', client, reference: reportReference(now), generated: formatStamp(now), image, imageW, imageH, description: v.description, objects: v.objects, safety: v.brandSafety, reasoning: v.reasoning, text: v.text, people: v.people, riskChecks: v.riskChecks, suitableFor: v.suitableFor, avoidFor: v.avoidFor, actions: v.actions, confidence: v.confidence, limitations: v.limitations })
                    .save(reportFileName('Visual Intelligence Report', client, now));
            }));
        }
        
        /**
         * Renders the Verify Propagation Map view.
         */
        /**
         * Renders the Client Management view.
         */
        /** Export, CSV import with a dry-run preview, and the archived-clients list. Shown on the Client Management page. */
        function renderClientTools(el: HTMLElement | null) {
            if (!el) return;
            const owner = !!appState.canDeleteClients;
            const readOnly = authState.role === 'viewer';
            el.innerHTML = `
                <div class="card" style="margin-top:1.5rem;"><div class="card-body pb-0"><h3>Import and export</h3></div><div class="card-body">
                    <p class="text-secondary">Move clients in and out with a spreadsheet. Columns: <code>name, website, industry, home_state, include_terms, exclude_terms</code>. You see a preview before anything is saved.</p>
                    <button id="clients-export" class="btn btn-outline" type="button">Download CSV</button>
                    ${readOnly ? '' : '<label class="btn btn-outline" style="cursor:pointer;">Import CSV<input id="clients-import-file" type="file" accept=".csv,text/csv" hidden></label>'}
                    <span id="clients-io-msg" class="error-message" role="alert"></span>
                    <div id="clients-import-preview"></div>
                </div></div>
                ${owner ? '<div id="clients-archived" style="margin-top:1.5rem;"></div>' : ''}`;
            const msg = el.querySelector('#clients-io-msg') as HTMLElement;
            const preview = el.querySelector('#clients-import-preview') as HTMLElement;

            el.querySelector('#clients-export')?.addEventListener('click', async () => {
                msg.textContent = '';
                try {
                    const res = await apiFetch('/api/clients?format=csv');
                    if (!res.ok) throw new Error((await readApiJson(res)).error || 'Export failed.');
                    const blob = await res.blob();
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'clients.csv';
                    document.body.appendChild(a); a.click(); a.remove();
                    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
                } catch (e: any) { msg.textContent = e.message; }
            });

            el.querySelector('#clients-import-file')?.addEventListener('change', async (ev) => {
                const input = ev.target as HTMLInputElement;
                const file = input.files && input.files[0];
                input.value = '';
                msg.textContent = ''; preview.innerHTML = '';
                if (!file) return;
                if (file.size > 400 * 1024) { msg.textContent = 'That file is too large (limit about 400 KB).'; return; }
                const csv = await file.text();
                const post = async (dryRun: boolean) => {
                    const res = await apiFetch('/api/clients', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv, dryRun }) });
                    const out = await readApiJson(res);
                    if (!res.ok) throw new Error(out.error || 'Import failed.');
                    return out;
                };
                try {
                    const dry = await post(true);
                    const rows = dry.results.map((r: any) => `<tr><td>${r.row}</td><td>${escapeHtml(r.name || '(blank)')}</td><td>${r.ok ? 'Ready to add' : '<span class="error-message">' + escapeHtml(r.error) + '</span>'}</td></tr>`).join('');
                    preview.innerHTML = `<p style="margin-top:1rem;"><strong>${dry.added}</strong> ready to add, <strong>${dry.rejected}</strong> will be skipped. Nothing has been saved yet.</p>
                        <div style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Row</th><th>Client</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>
                        ${dry.added ? `<button id="clients-import-go" class="btn btn-primary" type="button" style="margin-top:0.75rem;">Add ${dry.added} client${dry.added === 1 ? '' : 's'}</button>` : ''}`;
                    preview.querySelector('#clients-import-go')?.addEventListener('click', async (e) => {
                        (e.currentTarget as HTMLButtonElement).disabled = true;
                        try {
                            const done = await post(false);
                            showToast(`${done.added} client${done.added === 1 ? '' : 's'} added.`);
                            await fetchClients(); renderClientsView(); updateClientSwitcher();
                        } catch (err: any) { msg.textContent = err.message; }
                    });
                } catch (err: any) { msg.textContent = err.message; }
            });

            if (owner) renderArchivedClients(el.querySelector('#clients-archived') as HTMLElement);
        }

        /** Archived clients (owners): restore, or delete for good. Archived clients are deleted automatically after the retention period. */
        async function renderArchivedClients(el: HTMLElement | null) {
            if (!el) return;
            let d: any;
            try { d = await readApiJson(await apiFetch('/api/clients?archived=1')); if (d.error) throw new Error(d.error); } catch { el.innerHTML = ''; return; }
            if (!d.clients.length) { el.innerHTML = ''; return; }
            const fmt = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Archived clients (${d.clients.length})</h3></div><div class="card-body" style="overflow-x:auto;">
                <p class="text-secondary">Archived clients are hidden and stop collecting. They are deleted for good after ${d.retentionDays} days.</p>
                <table class="table table-sm"><thead><tr><th>Client</th><th>Deleted for good on</th><th></th></tr></thead><tbody>${d.clients.map((c: any) => `<tr>
                    <td>${escapeHtml(c.name)}</td><td>${fmt(c.purgeAt)}</td>
                    <td><button class="btn btn-outline" data-restore-client="${escapeHtml(c.id)}">Restore</button> <button class="btn btn-outline" data-purge-client="${escapeHtml(c.id)}">Delete now</button></td></tr>`).join('')}</tbody></table></div></div>`;
            el.querySelectorAll('[data-restore-client]').forEach(b => b.addEventListener('click', async () => {
                const r = await clientRequest(`/api/clients?id=${encodeURIComponent((b as HTMLElement).dataset.restoreClient || '')}`, 'PATCH', { archived: false }, 'Could not restore the client.');
                if (!r.ok) return;
                showToast('Client restored. WhatsApp collection stays paused until you turn it back on.');
                await fetchClients(); renderClientsView(); updateClientSwitcher();
            }));
            el.querySelectorAll('[data-purge-client]').forEach(b => b.addEventListener('click', () => {
                showConfirmationModal('Delete this client permanently, with its objectives, indicators and WhatsApp data? This cannot be undone.', async () => {
                    const r = await clientRequest(`/api/clients?id=${encodeURIComponent((b as HTMLElement).dataset.purgeClient || '')}&permanent=1`, 'DELETE', undefined, 'Could not delete the client.');
                    if (r.ok) { showToast('Client deleted permanently.'); renderArchivedClients(el); }
                });
            }));
        }

        /** Owners choose who can see a restricted client. Everyone else sees it only if ticked. */
        async function loadAccessControls(client: Client) {
            const group = document.getElementById('edit-client-access-group');
            const box = document.getElementById('edit-client-restricted') as HTMLInputElement | null;
            const list = document.getElementById('edit-client-access-list');
            if (!group || !box || !list) return;
            if (!appState.canDeleteClients) { group.classList.add('hidden'); return; }
            group.classList.remove('hidden');
            box.checked = !!client.restricted;
            list.innerHTML = '<span class="text-secondary">Loading people…</span>';
            try {
                const t = await readApiJson(await apiFetch('/api/team'));
                const people = (t.members || []).filter((m: any) => m.role !== 'owner');
                const ids = new Set(client.accessUserIds || []);
                list.innerHTML = people.length ? people.map((m: any) => `<label style="display:block;"><input type="checkbox" class="edit-client-access" value="${escapeHtml(m.id)}" ${ids.has(m.id) ? 'checked' : ''}> ${escapeHtml(m.name || m.email)} <span class="text-secondary">(${roleLabel(m.role)})</span></label>`).join('')
                    : '<span class="text-secondary">No members yet. Invite people on the Team page.</span>';
            } catch { list.innerHTML = stateError('load your team', null); document.getElementById('state-retry')?.addEventListener('click', () => loadAccessControls(client)); }
            const sync = () => list.classList.toggle('hidden', !box.checked);
            box.onchange = sync; sync();
        }
        function readAccessControls(): { restricted: boolean; accessUserIds: string[] } | undefined {
            const group = document.getElementById('edit-client-access-group');
            if (!group || group.classList.contains('hidden')) return undefined;
            return {
                restricted: (document.getElementById('edit-client-restricted') as HTMLInputElement).checked,
                accessUserIds: Array.from(document.querySelectorAll('.edit-client-access:checked')).map(i => (i as HTMLInputElement).value),
            };
        }

        let closeAddDialog: (() => void) | null = null;

        function renderClientsView() {
            const container = document.getElementById('clients-view');
            if (!container) return;

            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Client Management</h2>
                        <p class="text-secondary">Manage your portfolio of clients. <button type="button" class="link-button" id="clients-guided-setup" title="Walk through setting up a workspace, step by step">Guided setup</button></p>
                    </div>
                    <div class="view-header__search">
                        <svg class="view-header__search-icon" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="search" id="client-search-input" class="input input-bordered w-full" placeholder="Search by name or industry...">
                    </div>
                </div>
                <div class="clients-grid" id="clients-grid-container">
                    <!-- Client cards will be rendered here -->
                </div>
                <div id="clients-tools"></div>
            `;
            renderClientTools(container.querySelector('#clients-tools') as HTMLElement);
            // the setup walkthrough opens once for a new workspace; this is the way back to it at any time
            document.getElementById('clients-guided-setup')?.addEventListener('click', () => openSetupWizard());
            
            const searchInput = document.getElementById('client-search-input') as HTMLInputElement;
            const gridContainer = document.getElementById('clients-grid-container');

            // Clients saved only in this browser by an earlier version: offer to move them to the organisation.
            const leftovers = localClientsToImport();
            if (leftovers.length && !getFlag(orgKey('prvail_clients_dismissed'))) {
                const note = document.createElement('div');
                note.className = 'card';
                note.setAttribute('role', 'status');
                note.style.cssText = 'margin-bottom:1rem;';
                note.innerHTML = `<div class="card-body" style="display:flex; gap:1rem; align-items:center; flex-wrap:wrap;">
                    <span style="flex:1; min-width:240px;"><strong>${leftovers.length} client${leftovers.length === 1 ? ' is' : 's are'} saved only in this browser.</strong> Move ${leftovers.length === 1 ? 'it' : 'them'} to your organisation so your team can see ${leftovers.length === 1 ? 'it' : 'them'}.</span>
                    <button id="clients-import-button" class="btn btn-primary" type="button">Move to organisation</button>
                    <button id="clients-import-dismiss" class="btn btn-outline" type="button">Not now</button></div>`;
                gridContainer?.parentElement?.insertBefore(note, gridContainer);
                document.getElementById('clients-import-button')?.addEventListener('click', async (e) => {
                    const btn = e.currentTarget as HTMLButtonElement;
                    btn.disabled = true;
                    const r = await importLocalClients(leftovers);
                    if (!r) { showToast('Could not move the clients. Try again.', 'error'); btn.disabled = false; return; }
                    setFlag(orgKey('prvail_clients_imported'));
                    showToast(`${r.added} added${r.skipped ? `, ${r.skipped} skipped (already there or invalid)` : ''}.`);
                    await fetchClients();
                    renderClientsView();
                    updateClientSwitcher();
                });
                document.getElementById('clients-import-dismiss')?.addEventListener('click', () => { setFlag(orgKey('prvail_clients_dismissed')); note.remove(); });
            }

            const updateClientList = (filter: string) => {
                if (!gridContainer) return;

                const searchTerm = filter.trim().toLowerCase();
                const filteredClients = appState.clients.filter(client =>
                    client.name.toLowerCase().includes(searchTerm) ||
                    client.industry.toLowerCase().includes(searchTerm)
                );
                
                if (filteredClients.length > 0) {
                    const clientsHtml = filteredClients.map(client => {
                        const logoContent = safeLogo(client.logoUrl) 
                            ? `<img src="${safeLogo(client.logoUrl)}" alt="${escapeHtml(client.name)} logo">`
                            : escapeHtml(getInitials(client.name));

                        return `
                        <div class="card client-card">
                            <div class="client-card-body pb-0">
                                <div class="client-card__logo">${logoContent}</div>
                                <div>
                                    <div class="client-card__name">${escapeHtml(client.name)}</div>
                                    <div class="client-card__industry">${escapeHtml(client.industry)}</div>
                                    ${client.website ? `<div class="client-card__industry"><a href="${escapeHtml(httpUrl(client.website))}" target="_blank" rel="noopener noreferrer">${escapeHtml(client.website.replace(/^https?:\/\//, ""))}</a></div>` : '<div class="client-card__industry text-secondary">No website yet. Edit to add it.</div>'}
                                </div>
                            </div>
                            <div class="client-card__actions">
                                <button class="btn btn-ghost btn-sm btn-square client-card__edit-btn" data-client-id="${escapeHtml(client.id)}" aria-label="Edit client">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
                                </button>
                                <button class="btn btn-ghost btn-sm btn-square client-card__delete-btn" data-client-id="${escapeHtml(client.id)}" aria-label="Archive client">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                                </button>
                            </div>
                        </div>
                    `}).join('');
                     gridContainer.innerHTML = clientsHtml + `
                        <div class="card client-card--add" id="add-client-button">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                            <span>Add New Client</span>
                        </div>
                    `;
                } else if (searchTerm) {
                    gridContainer.innerHTML = `<div class="no-clients-found">
                        <h4>No Results Found</h4>
                        <p>Your search for "${escapeHtml(filter)}" did not match any clients.</p>
                    </div>`;
                } else { // No search term, and no clients exist
                     gridContainer.innerHTML = `
                        <div class="card client-card--add" id="add-client-button">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                            <span>Add New Client</span>
                        </div>
                    `;
                }
                
                // Re-attach all event listeners
                document.getElementById('add-client-button')?.addEventListener('click', () => { closeAddDialog = openDialog(document.getElementById('add-client-modal-overlay')!); });
                
                if (!appState.canDeleteClients) document.querySelectorAll('.client-card__delete-btn').forEach(b => b.remove());
                document.querySelectorAll('.client-card__delete-btn').forEach(button => {
                    button.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const clientId = (e.currentTarget as HTMLElement).dataset.clientId;
                        if (clientId) {
                            showConfirmationModal('Archive this client? It disappears from your lists and stops collecting. You can restore it for 30 days, after which it is deleted for good.', () => {
                                handleDeleteClient(clientId);
                            });
                        }
                    });
                });

                document.querySelectorAll('.client-card__edit-btn').forEach(button => {
                    button.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const clientId = (e.currentTarget as HTMLElement).dataset.clientId;
                        const clientToEdit = appState.clients.find(c => c.id === clientId);
                        if (clientToEdit) {
                            showEditClientModal(clientToEdit);
                        }
                    });
                });
            };

            updateClientList(''); // Initial render

            searchInput?.addEventListener('input', (e) => {
                updateClientList((e.target as HTMLInputElement).value);
            });
        }

        // --- NEW MODULE RENDER FUNCTIONS ---
        // --- LIVE INTEL FEED (real articles from /api/feed, pulled via /api/pull) ---
        const escapeHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

        const INTEL_SECTORS = ['Banking & Finance', 'Energy & Utilities', 'Plantation & Agriculture', 'Technology & Digital',
            'Telecom & Media', 'Property & Construction', 'Manufacturing & Trade', 'Healthcare', 'Education',
            'Transport & Logistics', 'Retail & Consumer', 'Tourism & Hospitality', 'Environment & Climate',
            'Regulation & Policy', 'Other'];
        const FEED_POLL_MS = 60000; // the open feed re-reads what is stored every minute. News itself is collected by the app every 5 minutes, with nobody pressing anything.

        function timeAgo(unixSeconds: number): string {
            const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
            if (diff < 60) return 'just now';
            if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
            if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
            return `${Math.floor(diff / 86400)} d ago`;
        }
        /** The clock time an article was published, Malaysian time: "4:42 pm", or "28 Nov, 4:42 pm" once it is not today. */
        const clockOf = (unixSeconds: number) => {
            const d = new Date(unixSeconds * 1000), MY = 'Asia/Kuala_Lumpur';
            const today = new Date().toLocaleDateString('en-GB', { timeZone: MY }) === d.toLocaleDateString('en-GB', { timeZone: MY });
            const clock = d.toLocaleTimeString('en-GB', { timeZone: MY, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([ap])m/i, (_, x) => ' ' + x.toLowerCase() + 'm');
            return today ? clock : `${d.toLocaleDateString('en-GB', { timeZone: MY, day: 'numeric', month: 'short' })}, ${clock}`;
        };
        /** The full stamp for a tooltip: "28 Nov 2026, 4:42 pm MYT". */
        const stampOf = (unixSeconds: number) => `${new Date(unixSeconds * 1000).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' })} MYT`;

        const feedFilters = { sector: '', sentiment: '', audience: '', risk: '', state: '' };
        let feedStateTouched = false; // until the user picks a state, the feed opens on the current client's home state
        let feedChannel: 'news' | 'social' | 'whatsapp' | 'facebook' | 'threads' | 'telegram' = 'news';
        // The feed opens on every article (broad) with routine weather and traffic bulletins left out. Both choices are remembered on this device.
        const lsGet = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
        const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* the choice lasts for this visit */ } };
        let feedScope: 'client' | 'broad' = lsGet('feedScope', 'broad') === 'client' ? 'client' : 'broad';
        let feedHideRoutine = lsGet('feedHideRoutine', '1') !== '0';
        let feedObjectives: any[] = [];
        const num = (n: number) => Number(n || 0).toLocaleString("en-GB");
        /** The name of an active objective this story bears on (same sector or audience, and the same client when one is chosen), or null. */
        const objectiveFor = (it: any): string | null => {
            const cur = appState.currentClientId;
            const o = feedObjectives.find((x: any) => (!x.clientId || !cur || x.clientId === cur) && ((x.sector && x.sector === it.sector) || (x.audience && x.audience === it.audience)));
            return o ? String(o.name).slice(0, 28) : null;
        };

        // --- RISK FLAGS (ONSA / fitnah / scam) ---
        // Flags are AI suggestions for a person to read. Nothing is hidden, removed or reported because of one.
        let riskMinConf = 60; // the organisation's threshold, refreshed from every response that carries it
        function riskBadge(it: any): string {
            if (!it || !it.risk || it.risk === 'none' || (it.riskConf ?? 0) < riskMinConf) return '';
            // The advisory words sit on screen, not only in the tooltip: a phone shows no tooltip, and red alone reads as a finding.
            return `<span class="badge badge-warning" title="${RISK_TOOLTIP}">⚑ ${escapeHtml(riskFlagText(it.risk, it.riskConf))}</span>`;
        }

        /** Verify: counts of flagged items over a period, the organisation's threshold, a CSV for client reports and the newest flags. */
        async function renderRiskSummary(el: HTMLElement, days = 30) {
            el.innerHTML = `<div class="card"><div class="card-body">${stateLoading('Loading the risk summary…')}</div></div>`;
            try {
                const d = await readApiJson(await apiFetch(`/api/risk?days=${days}`));
                if (d.error) throw new Error(d.error);
                riskMinConf = d.minConf;
                const labels = Object.keys(RISK_LABELS);
                const sources: { [k: string]: string } = { news: 'News', social: 'Social', whatsapp: 'Client WhatsApp', facebook: 'Client Facebook', threads: 'Client Threads' };
                const rows = Object.keys(d.counts).map(k => `<tr class="risk-row"><td><strong>${sources[k] || k}</strong></td>${labels.map(l => `<td data-label="${RISK_LABELS[l]}">${d.counts[k][l] || 0}</td>`).join('')}</tr>`).join('');
                const list = d.items.slice(0, 10).map((i: any) => `<li class="dash-headline"><div>${riskBadge(i)}</div>${i.url ? `<a href="${escapeHtml(i.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.text.slice(0, 160))}</a>` : escapeHtml(i.text.slice(0, 160))}
                    <div class="text-secondary">${sources[i.kind] || i.kind} · ${fullDate(i.publishedAt)}</div></li>`).join('') || '<li class="text-secondary">No flags in this period.</li>';
                el.innerHTML = `<div class="card"><div class="card-body">
                    <p class="text-secondary">Items the AI thinks may be a scam, impersonation, racial or religious hate, or other harm. They are suggestions for a person to check, not findings.</p>
                        <div style="display:flex; gap:0.75rem; align-items:center; flex-wrap:wrap; margin-bottom:0.75rem;">
                            <label for="risk-days"><strong>Period</strong></label>
                            <select id="risk-days" class="select select-bordered w-full" style="width:auto;">${[7, 30, 90].map(n => `<option value="${n}" ${n === d.days ? 'selected' : ''}>Last ${n} days</option>`).join('')}</select>
                            <button id="risk-csv" class="btn btn-outline" type="button">Download for client report (CSV)</button>
                        </div>
                        <div class="risk-table-wrap"><table class="table table-sm risk-table"><thead><tr><th>Source</th>${labels.map(l => `<th>${RISK_LABELS[l]}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
                        <ul class="dash-list" style="margin-top:0.75rem;">${list}</ul>
                        <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap; margin-top:0.75rem;">
                            <label for="risk-min"><strong>Show flags at or above</strong></label>
                            <input id="risk-min" type="number" min="1" max="100" value="${d.minConf}" class="input input-bordered w-full" style="width:5.5rem;" ${d.canEdit ? '' : 'disabled'}> %
                            ${d.canEdit ? '<button id="risk-min-save" class="btn btn-outline" type="button">Save</button>' : '<span class="text-secondary">Only an organisation owner can change this.</span>'}
                        </div></div></div>`;
                el.querySelector('#risk-days')?.addEventListener('change', (e) => renderRiskSummary(el, Number((e.target as HTMLSelectElement).value)));
                el.querySelector('#risk-csv')?.addEventListener('click', async () => {
                    try {
                        const res = await apiFetch(`/api/risk?days=${d.days}&format=csv`);
                        if (!res.ok) throw new Error('Could not build the file.');
                        const url = URL.createObjectURL(await res.blob());
                        const a = document.createElement('a'); a.href = url; a.download = `risk-summary-${new Date().toISOString().slice(0, 10)}.csv`;
                        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
                    } catch (e: any) { showToast(e.message, 'error'); }
                });
                el.querySelector('#risk-min-save')?.addEventListener('click', async () => {
                    const v = Number((el.querySelector('#risk-min') as HTMLInputElement).value);
                    const r = await readApiJson(await apiFetch('/api/risk', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minConf: v }) }));
                    if (r.error) showToast(r.error, 'error'); else { showToast('Saved.'); renderRiskSummary(el, d.days); }
                });
            } catch (e: any) { el.innerHTML = `<div class="card"><div class="card-body">${stateError('load the risk summary', e)}</div></div>`; }
        }

        // --- CLIENT WHATSAPP (a client's own WhatsApp Business number; text and time only, kept 14 days) ---
        async function loadWhatsAppFeed() {
            const list = document.getElementById('intel-feed-list');
            const status = document.getElementById('intel-feed-status');
            if (!list || !status) return null;
            try {
                const conns = await readApiJson(await apiFetch('/api/whatsapp'));
                if (conns.error) throw new Error(conns.error);
                const owner = !!conns.canManage;
                let clients: any[] = [];
                if (owner) { const c = await readApiJson(await apiFetch('/api/clients')); clients = c.clients || []; }
                const used = new Set((conns.connections || []).map((c: any) => c.clientId));
                const free = clients.filter(c => !used.has(c.id));
                const rows = (conns.connections || []).map((c: any) => `<tr>
                    <td><strong>${escapeHtml(c.clientName || 'Client')}</strong>${c.label ? '<div class="text-secondary">' + escapeHtml(c.label) + '</div>' : ''}</td>
                    <td>${c.status === 'pending'
                        ? `<span class="badge badge-ghost">Waiting</span><div class="text-secondary">Send this code as a WhatsApp message to the client number: <strong>${escapeHtml(c.pairingCode)}</strong></div>`
                        : `<span class="badge badge-success">Connected</span><div class="text-secondary">${c.messageCount} stored${c.lastMessageAt ? ' · last ' + timeAgo(c.lastMessageAt) : ''}</div>`}</td>
                    <td>${owner ? `<label><input type="checkbox" data-wa-include="${escapeHtml(c.id)}" ${c.includeInCoverage ? 'checked' : ''}> Include in coverage</label>` : (c.includeInCoverage ? 'Included' : 'Excluded')}</td>
                    <td>${owner ? `<button class="btn btn-outline" data-wa-remove="${escapeHtml(c.id)}" type="button">Disconnect</button>` : ''}</td></tr>`).join('');
                const form = !owner ? '' : !conns.serverConfigured
                    ? `<p class="text-secondary">WhatsApp is not switched on for this site yet. The site operator needs to set <code>WHATSAPP_VERIFY_TOKEN</code> and <code>WHATSAPP_APP_SECRET</code> and register the webhook <code>${escapeHtml(conns.webhookPath)}</code> with Meta.</p>`
                    : free.length ? `<div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:end; margin-top:0.75rem;">
                        <div class="form-control"><label for="wa-client">Client</label><select id="wa-client" class="select select-bordered w-full">${free.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}</select></div>
                        <div class="form-control"><label for="wa-pnid">Phone number ID (from Meta, digits only)</label><input id="wa-pnid" class="input input-bordered w-full" inputmode="numeric" autocomplete="off"></div>
                        <div class="form-control"><label for="wa-label">Label (optional)</label><input id="wa-label" class="input input-bordered w-full" maxlength="80"></div>
                        <button id="wa-connect" class="btn btn-primary" type="button">Connect</button></div>`
                    : '<p class="text-secondary">Every client already has a connection. Add a client first to connect another number.</p>';
                const msgs = await readApiJson(await apiFetch('/api/whatsapp?messages=1&limit=60'));
                if (msgs.error) throw new Error(msgs.error);
                riskMinConf = msgs.minConf ?? riskMinConf;
                const flaggedOnly = feedFilters.risk === 'flagged';
                const items = (msgs.items || []).filter((m: any) => (!feedFilters.sentiment || m.sentiment === feedFilters.sentiment) && (!flaggedOnly || riskBadge(m)));
                list.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Client WhatsApp</h3>
                    <p class="text-secondary">Messages to and from a client's own WhatsApp Business number, once the client has agreed to it. Only the message text and time are stored: no phone numbers or names, and number-like digits and e-mail addresses are blanked out. Deleted after ${conns.retentionDays} days.</p></div>
                    <div class="card-body">${rows ? `<div style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Client</th><th>Status</th><th>Coverage</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="text-secondary">No numbers connected yet.</p>'}${form}</div></div>`
                    + (items.length ? items.map((m: any) => `<div class="card signal-mention-card">
                        <div class="mention-card-body pb-0"><div><div class="mention-card__source"><span class="badge badge-ghost">${m.direction === 'outbound' ? 'Sent' : 'Received'}</span> ${riskBadge(m)}</div>
                        <div class="mention-card__timestamp">${timeAgo(m.publishedAt)}</div></div></div>
                        <p class="mention-card__content">${escapeHtml(m.text)}</p>
                        <div class="mention-card__footer">${m.sentiment ? `<div class="sentiment-tag sentiment-tag--${escapeHtml(m.sentiment.toLowerCase())}">${escapeHtml(m.sentiment)}</div>` : '<div class="sentiment-tag">Untagged</div>'}
                        <div class="mention-card__author">${escapeHtml([m.sector, m.audience].filter(Boolean).join(' · '))}</div></div></div>`).join('')
                        : '<div class="empty-state"><p>No WhatsApp messages stored yet.</p></div>');
                status.textContent = `WhatsApp: ${(conns.connections || []).length} connection(s) · messages are tagged on the next scheduled run`;
                const api = async (url: string, method: string, body?: any) => {
                    const r = await readApiJson(await apiFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
                    if (r.error) { showToast(r.error, 'error'); return null; }
                    return r;
                };
                list.querySelectorAll('[data-wa-include]').forEach(el => el.addEventListener('change', async () => {
                    await api(`/api/whatsapp?id=${encodeURIComponent((el as HTMLElement).dataset.waInclude!)}`, 'PATCH', { includeInCoverage: (el as HTMLInputElement).checked });
                    loadWhatsAppFeed();
                }));
                list.querySelectorAll('[data-wa-remove]').forEach(el => el.addEventListener('click', async () => {
                    if (!confirm('Disconnect this number and delete its stored messages?')) return;
                    if (await api(`/api/whatsapp?id=${encodeURIComponent((el as HTMLElement).dataset.waRemove!)}`, 'DELETE')) loadWhatsAppFeed();
                }));
                list.querySelector('#wa-connect')?.addEventListener('click', async () => {
                    const r = await api('/api/whatsapp', 'POST', {
                        clientId: (list.querySelector('#wa-client') as HTMLSelectElement).value,
                        phoneNumberId: (list.querySelector('#wa-pnid') as HTMLInputElement).value.trim(),
                        label: (list.querySelector('#wa-label') as HTMLInputElement).value,
                    });
                    if (r) { showToast('Added. Now send the pairing code to the number.'); loadWhatsAppFeed(); }
                });
                return msgs;
            } catch (e: any) {
                list.innerHTML = stateError('load WhatsApp messages', e);
                document.getElementById('state-retry')?.addEventListener('click', () => loadWhatsAppFeed());
                return null;
            }
        }


        /** Asks the backend to fetch + tag new articles. Returns the API response (or null on failure). */
        async function pullLatestNews(): Promise<any> {
            try {
                const res = await apiFetch('/api/pull', { method: 'POST' });
                return await res.json();
            } catch (e) {
                console.error('Pull failed', e);
                return null;
            }
        }


        const SOCIAL_LABELS: { [key: string]: string } = { youtube: 'YouTube', reddit: 'Reddit', telegram: 'Telegram', threads: 'Threads', bluesky: 'Bluesky', instagram: 'Instagram' };

        async function loadSocialFeed() {
            const list = document.getElementById('intel-feed-list');
            const status = document.getElementById('intel-feed-status');
            if (!list || !status) return null;
            const qs = new URLSearchParams({ limit: '60' });
            if (feedHideRoutine) qs.set('routine', 'hide');
            if (feedScope === 'client' && appState.currentClientId) qs.set('clientId', appState.currentClientId);
            (Object.keys(feedFilters) as (keyof typeof feedFilters)[]).forEach(k => { if (feedFilters[k]) qs.set(k, feedFilters[k]); });
            try {
                const res = await apiFetch(`/api/social?${qs}`);
                const data = await res.json();
                if (data.error) throw new Error(data.error);
                riskMinConf = data.minConf ?? riskMinConf;
                const cfg = data.configured || {};
                if (!cfg.youtube && !cfg.reddit) {
                    list.innerHTML = `<div class="card"><div class="card-body">
                        <h3>Social sources are not switched on yet</h3>
                        <p>This view collects public YouTube comments and Reddit posts through their official APIs. An administrator needs to add the API credentials to the project first.</p>
                        <p class="text-secondary">Until then the platform covers online news only.</p></div></div>`;
                    status.textContent = 'Social: not configured';
                    return data;
                }
                if (!data.items.length) {
                    list.innerHTML = `<div class="empty-state"><p>No social posts${data.total ? ' match these filters' : ' yet'}. ${data.total ? '' : 'They are collected automatically.'}</p></div>`;
                } else {
                    list.innerHTML = data.items.map((it: any) => `
                        <div class="card signal-mention-card">
                            <div class="mention-card-body pb-0"><div>
                                <div class="mention-card__source"><span class="badge badge-ghost">${escapeHtml(SOCIAL_LABELS[it.channel] || it.channel)}</span> ${escapeHtml(it.label || '')} ${riskBadge(it)}</div>
                                <div class="mention-card__timestamp">${timeAgo(it.publishedAt)}${it.score ? ` · ${it.score} ${it.channel === 'youtube' ? 'likes' : 'upvotes'}` : ''}</div>
                            </div></div>
                            <p class="mention-card__content"><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.text)}</a></p>
                            <div class="mention-card__footer">
                                ${it.sentiment ? `<div class="sentiment-tag sentiment-tag--${escapeHtml(it.sentiment.toLowerCase())}">${escapeHtml(it.sentiment)}</div>` : '<div class="sentiment-tag">Untagged</div>'}
                                <div class="mention-card__author">${escapeHtml([it.sector, it.audience].filter(Boolean).join(' · '))}</div>
                            </div>
                        </div>`).join('');
                }
                status.textContent = `${data.total} social posts stored (kept ${data.retentionDays} days)${data.lastPull ? ` · last pulled ${timeAgo(data.lastPull)}` : ''}`;
                return data;
            } catch (e: any) {
                list.innerHTML = stateError('load social posts', e);
                document.getElementById('state-retry')?.addEventListener('click', () => loadSocialFeed());
                return null;
            }
        }

        
        // --- TELEGRAM (public channels via cron scraper + bot webhook; text only, 14 days) ---
        /** The status of every Telegram channel the cron worker reads, in plain words, with a button to read one now. Never blocks the feed: if it cannot load it says nothing. */
        async function telegramHealthHtml(): Promise<string> {
            try {
                const h = await (await apiFetch('/api/telegram-health')).json();
                if (h.error) return '';
                const tone = (s: string) => (s === 'working' ? 'pos' : s === 'waiting' ? 'neu' : 'neg');
                const rows = (h.channels || []).map((c: any) => `<tr><td><a href="https://t.me/${encodeURIComponent(c.handle)}" target="_blank" rel="noopener noreferrer">@${escapeHtml(c.handle)}</a></td>
                    <td><span class="au-chip au-chip--${tone(c.state)}">${escapeHtml(c.label)}</span></td>
                    <td>${c.lastRun ? timeAgo(c.lastRun) : 'never'}</td><td>${c.messages ?? 0} / ${c.matched ?? 0}</td><td>${c.stored ?? 0}</td>
                    <td class="text-secondary" style="font-size:.85rem;">${escapeHtml(c.hint)}</td></tr>`).join('');
                const sum = h.summary || { total: 0, working: 0, needAttention: 0 };
                return `<div class="card" id="tg-health"><div class="card-body pb-0"><h3>Channel status</h3>
                    <p class="text-secondary">${sum.total ? `${sum.working} of ${sum.total} channels are working${sum.needAttention ? `, ${sum.needAttention} need attention` : ''}.` : 'The cron worker has not read any channel yet.'} Bot webhook: <strong>${h.webhook && h.webhook.enabled ? 'on' : 'off'}</strong>${h.webhook && h.webhook.enabled ? '' : ' (set TELEGRAM_WEBHOOK_SECRET on Pages to receive bot messages)'}.</p></div>
                    <div class="card-body">${rows ? `<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Channel</th><th>Status</th><th>Last read</th><th>On page / matched</th><th>Stored</th><th>What it means</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
                    <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.75rem;align-items:center;"><label for="tg-check-input" class="sr-only">Channel name</label><input id="tg-check-input" class="input input-bordered" placeholder="Channel name, e.g. bernamaofficial" maxlength="60" /><button type="button" id="tg-check-btn" class="btn btn-outline">Check a channel now</button><span id="tg-check-msg" class="text-secondary" role="status"></span></div></div></div>`;
            } catch { return ''; }
        }
        function wireTelegramHealth(root: HTMLElement) {
            const btn = root.querySelector<HTMLButtonElement>('#tg-check-btn'), input = root.querySelector<HTMLInputElement>('#tg-check-input'), msg = root.querySelector<HTMLElement>('#tg-check-msg');
            if (!btn || !input || !msg) return;
            btn.addEventListener('click', async () => {
                const handle = input.value.trim(); if (!handle) { msg.textContent = 'Type a channel name.'; return; }
                btn.disabled = true; msg.textContent = 'Reading the channel…';
                try {
                    const r = await readApiJson(await apiFetch('/api/telegram-health', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }));
                    if (r.error) throw new Error(r.error);
                    msg.textContent = `@${r.handle}: ${r.label}. ${r.messages} message${r.messages === 1 ? '' : 's'} on the page, ${r.matched} mention a watched client or term. ${r.hint}`;
                } catch (e: any) { msg.textContent = e.message || 'Could not check the channel.'; }
                btn.disabled = false;
            });
        }

        async function loadTelegramFeed() {
            const list = document.getElementById('intel-feed-list');
            const status = document.getElementById('intel-feed-status');
            if (!list || !status) return null;
            const qs = new URLSearchParams({ limit: '60', channel: 'telegram' });
            if (feedHideRoutine) qs.set('routine', 'hide');
            if (feedScope === 'client' && appState.currentClientId) qs.set('clientId', appState.currentClientId);
            (Object.keys(feedFilters) as (keyof typeof feedFilters)[]).forEach(k => { if (feedFilters[k]) qs.set(k, feedFilters[k]); });
            try {
                const res = await apiFetch(`/api/social?${qs}`);
                const data = await res.json();
                if (data.error) throw new Error(data.error);
                const info = `<div class="card"><div class="card-body pb-0"><h3>Telegram</h3>
                    <p class="text-secondary">Public channel posts (from the channels listed in the cron worker) and messages from groups the PRVAIL bot has been added to. Only matching text is stored; no user names or IDs. Deleted after 14 days.</p>
                    <p class="text-secondary" style="font-size:0.85rem;">Public channels are set by the site operator in <code>cron-worker/wrangler.jsonc</code> (<code>TELEGRAM_PUBLIC_CHANNELS</code>). The bot webhook uses <code>TELEGRAM_WEBHOOK_SECRET</code> on Pages.</p></div></div>`;
                const health = await telegramHealthHtml();
                if (!data.items.length) {
                    list.innerHTML = info + health + `<div class="empty-state"><p>No Telegram posts yet. They appear once the cron worker is polling the public channels or the bot receives a matching message.</p></div>`;
                } else {
                    list.innerHTML = info + health + data.items.map((it: any) => `
                        <div class="card signal-mention-card">
                            <div class="mention-card-body pb-0"><div>
                                <div class="mention-card__source"><span class="badge badge-ghost">Telegram</span> ${escapeHtml(it.label || '')} ${riskBadge(it)}</div>
                                <div class="mention-card__timestamp">${timeAgo(it.publishedAt)}</div>
                            </div></div>
                            <p class="mention-card__content"><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.text)}</a></p>
                            <div class="mention-card__footer">
                                ${it.sentiment ? `<div class="sentiment-tag sentiment-tag--${escapeHtml(it.sentiment.toLowerCase())}">${escapeHtml(it.sentiment)}</div>` : '<div class="sentiment-tag">Untagged</div>'}
                            </div>
                        </div>`).join('');
                }
                status.textContent = `Telegram: ${data.items.length} post(s) shown`;
                wireTelegramHealth(list);
                return data;
            } catch (e: any) {
                list.innerHTML = stateError('load Telegram posts', e);
                document.getElementById('state-retry')?.addEventListener('click', () => loadTelegramFeed());
                status.textContent = 'Telegram: error';
                return null;
            }
        }

// --- CLIENT FACEBOOK (posts and comments that tag a client's Facebook Page; text, link and time only, kept 14 days) ---
        async function loadFacebookFeed(platform: 'facebook' | 'threads' = 'facebook') {
            const th = platform === 'threads', name = th ? 'Threads' : 'Facebook', qp = th ? '&platform=threads' : '', q1 = th ? '?platform=threads' : '';
            const list = document.getElementById('intel-feed-list');
            const status = document.getElementById('intel-feed-status');
            if (!list || !status) return null;
            try {
                const conns = await readApiJson(await apiFetch('/api/facebook' + q1));
                if (conns.error) throw new Error(conns.error);
                const owner = !!conns.canManage;
                let clients: any[] = [];
                if (owner) { const c = await readApiJson(await apiFetch('/api/clients')); clients = c.clients || []; }
                const rows = (conns.pages || []).map((c: any) => `<tr>
                    <td><strong>${escapeHtml(c.clientName || 'Client')}</strong><div class="text-secondary">${escapeHtml(c.pageName || (th ? 'Profile ' : 'Page ') + c.pageId)}</div></td>
                    <td>${c.lastError ? `<span class="badge badge-error">Problem</span><div class="text-secondary">${escapeHtml(c.lastError)}</div>` : `<span class="badge badge-success">Connected</span><div class="text-secondary">${c.mentionCount} stored${c.lastCheckedAt ? ' · checked ' + timeAgo(c.lastCheckedAt) : ' · not checked yet'}</div>`}</td>
                    <td>${owner ? `<label><input type="checkbox" data-fb-include="${escapeHtml(c.id)}" ${c.includeInCoverage ? 'checked' : ''}> Include in coverage</label>` : (c.includeInCoverage ? 'Included' : 'Excluded')}</td>
                    <td>${owner ? `<button class="btn btn-outline" data-fb-check="${escapeHtml(c.id)}" type="button">Check now</button> <button class="btn btn-outline" data-fb-remove="${escapeHtml(c.id)}" type="button">Disconnect</button>` : ''}</td></tr>`).join('');
                const form = !owner ? '' : !conns.serverConfigured
                    ? `<p class="text-secondary">${name} monitoring is not switched on for this site yet. The site operator needs to set <code>MFA_ENCRYPTION_KEY</code> (32 or more characters) so ${th ? 'access' : 'Page'} tokens can be stored encrypted.</p>`
                    : clients.length ? `<div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:end; margin-top:0.75rem;">
                        <div class="form-control"><label for="fb-client">Client</label><select id="fb-client" class="select select-bordered w-full">${clients.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}</select></div>
                        ${th ? '' : '<div class="form-control"><label for="fb-page">Facebook Page ID (digits)</label><input id="fb-page" class="input input-bordered w-full" inputmode="numeric" autocomplete="off"></div>'}
                        <div class="form-control"><label for="fb-token">${th ? 'Threads access token' : 'Page access token'}</label><input id="fb-token" class="input input-bordered w-full" type="password" autocomplete="off"></div>
                        <button id="fb-connect" class="btn btn-primary" type="button">Connect</button></div>
                        ${th ? '<p class="text-secondary" style="font-size:0.85rem;">Get a long-lived Threads access token for the client\'s profile in Meta for Developers (permissions threads_basic and threads_manage_mentions). PRVAIL finds the profile from the token, checks it with Threads before saving, stores it encrypted and never shows it again. Threads tokens last 60 days, so reconnect when the status shows a problem. Until Meta approves advanced access, only mentions by your app\'s testers appear.</p>' : '<p class="text-secondary" style="font-size:0.85rem;">Get the Page ID and a Page access token in Meta for Developers (Graph API Explorer: choose the Page, ask for pages_show_list, pages_read_engagement and pages_read_user_content). PRVAIL checks them with Facebook before saving, stores the token encrypted and never shows it again.</p>'}`
                    : `<p class="text-secondary">Add a client first, then connect its ${th ? 'Threads profile' : 'Facebook Page'}.</p>`;
                const msgs = await readApiJson(await apiFetch('/api/facebook?mentions=1&limit=60' + qp));
                if (msgs.error) throw new Error(msgs.error);
                riskMinConf = msgs.minConf ?? riskMinConf;
                const flaggedOnly = feedFilters.risk === 'flagged';
                const items = (msgs.items || []).filter((m: any) => (!feedFilters.sentiment || m.sentiment === feedFilters.sentiment) && (!flaggedOnly || riskBadge(m)));
                list.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Client ${name}</h3>
                    <p class="text-secondary">${th ? 'Public Threads posts that tag a client\'s profile, read with the access token the client gave you.' : 'Posts and comments that tag a client\'s Facebook Page, read with the Page access token the client gave you.'} Only the text, link and time are stored: no names or profile IDs, and number-like digits and e-mail addresses are blanked out. Deleted after ${conns.retentionDays} days.</p></div>
                    <div class="card-body">${rows ? `<div style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Client</th><th>Status</th><th>Coverage</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="text-secondary">No ${th ? 'profiles' : 'Pages'} connected yet.</p>`}${form}</div></div>`
                    + (items.length ? items.map((m: any) => `<div class="card signal-mention-card">
                        <div class="mention-card-body pb-0"><div><div class="mention-card__source"><span class="badge badge-ghost">${name}</span> ${riskBadge(m)}</div>
                        <div class="mention-card__timestamp">${timeAgo(m.publishedAt)}</div></div></div>
                        <p class="mention-card__content">${m.url ? `<a href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.text)}</a>` : escapeHtml(m.text)}</p>
                        <div class="mention-card__footer">${m.sentiment ? `<div class="sentiment-tag sentiment-tag--${escapeHtml(m.sentiment.toLowerCase())}">${escapeHtml(m.sentiment)}</div>` : '<div class="sentiment-tag">Untagged</div>'}
                        <div class="mention-card__author">${escapeHtml([m.sector, m.audience].filter(Boolean).join(' · '))}</div></div></div>`).join('')
                        : '<div class="empty-state"><p>No ${name} mentions stored yet.</p></div>');
                status.textContent = `${name}: ${(conns.pages || []).length} ${th ? 'profile' : 'Page'}(s) · read every 20 minutes, tagged on the next scheduled run`;
                const api = async (url: string, method: string, body?: any) => {
                    const r = await readApiJson(await apiFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
                    if (r.error) { showToast(r.error, 'error'); return null; }
                    return r;
                };
                list.querySelectorAll('[data-fb-include]').forEach(el => el.addEventListener('change', async () => {
                    await api(`/api/facebook?id=${encodeURIComponent((el as HTMLElement).dataset.fbInclude!)}`, 'PATCH', { includeInCoverage: (el as HTMLInputElement).checked });
                    loadFacebookFeed(platform);
                }));
                list.querySelectorAll('[data-fb-check]').forEach(el => el.addEventListener('click', async () => {
                    const r = await api(`/api/facebook?check=${encodeURIComponent((el as HTMLElement).dataset.fbCheck!)}${qp}`, 'POST');
                    if (r) showToast(r.added ? `${r.added} new mention(s) stored.` : 'Checked. Nothing new.');
                    loadFacebookFeed(platform);
                }));
                list.querySelectorAll('[data-fb-remove]').forEach(el => el.addEventListener('click', () => showConfirmationModal(`Disconnect this ${th ? 'profile' : 'Page'} and delete its token and stored mentions?`, async () => {
                    if (await api(`/api/facebook?id=${encodeURIComponent((el as HTMLElement).dataset.fbRemove!)}`, 'DELETE')) loadFacebookFeed(platform);
                })));
                list.querySelector('#fb-connect')?.addEventListener('click', async () => {
                    const tokenEl = list.querySelector('#fb-token') as HTMLInputElement;
                    const r = await api('/api/facebook' + q1, 'POST', {
                        clientId: (list.querySelector('#fb-client') as HTMLSelectElement).value,
                        pageId: th ? '' : (list.querySelector('#fb-page') as HTMLInputElement).value.trim(),
                        accessToken: tokenEl.value.trim(),
                    });
                    tokenEl.value = '';
                    if (r) { showToast(`Connected ${r.pageName || (th ? 'the profile' : 'the Page')}. Use Check now to read it straight away.`); loadFacebookFeed(platform); }
                });
                return msgs;
            } catch (e: any) {
                list.innerHTML = stateError('load ' + name + ' mentions', e);
                document.getElementById('state-retry')?.addEventListener('click', () => loadFacebookFeed(platform));
                return null;
            }
        }

        async function loadFeed() {
            if (feedChannel === 'social') return loadSocialFeed();
            if (feedChannel === 'whatsapp') return loadWhatsAppFeed();
            if (feedChannel === 'facebook') return loadFacebookFeed();
            if (feedChannel === 'threads') return loadFacebookFeed('threads');
            if (feedChannel === 'telegram') return loadTelegramFeed();
            const list = document.getElementById('intel-feed-list');
            const status = document.getElementById('intel-feed-status');
            if (!list || !status) return null;
            const qs = new URLSearchParams({ limit: '60' });
            (Object.keys(feedFilters) as (keyof typeof feedFilters)[]).forEach(k => { if (feedFilters[k]) qs.set(k, feedFilters[k]); });
            try {
                const res = await apiFetch(`/api/feed?${qs}`);
                const data = await res.json();
                if (data.error) throw new Error(data.error);
                riskMinConf = data.minConf ?? riskMinConf;
                if (!data.items.length) {
                    list.innerHTML = data.total
                        ? `<div class="empty-state"><h3>No articles match these filters</h3><p>Try a broader filter, or clear them to see all ${data.total} stored articles.</p><button type="button" class="btn btn-primary btn-sm" data-clear-feed-filters>Clear all filters</button></div>`
                        : `<div class="empty-state"><h3>No articles yet</h3><p>Malaysian headlines appear here as the app collects them, every 5 minutes.</p></div>`;
                    list.querySelector('[data-clear-feed-filters]')?.addEventListener('click', () => {
                        (['sector', 'sentiment', 'audience', 'risk', 'state'] as const).forEach((k) => { feedFilters[k] = ''; const el = document.getElementById(`feed-filter-${k}`) as HTMLSelectElement | null; if (el) el.value = ''; });
                        feedStateTouched = true; loadFeed();
                    });
                } else {
                    list.innerHTML = data.items.map((it: any) => {
                        const lang = langOf(it.title);
                        const obj = objectiveFor(it);
                        const related: any[] = it.relatedArticles || [];
                        const t = escapeHtml(String(it.title || '').slice(0, 500));
                        const srcUrl = /^https?:\/\//i.test(String(it.url || '')) ? escapeHtml(String(it.url)) : '';
                        return `
                        <div class="card signal-mention-card monitor-card${it.routine ? ' is-routine' : ''}" data-article="${escapeHtml(String(it.id || ''))}">
                            <div class="monitor-card__meta">
                                <span class="lang-pill lang-pill--${lang}" lang="${lang === 'zh' ? 'zh' : lang === 'ta' ? 'ta' : lang}">${LANG_LABEL[lang]}</span>
                                <span class="mention-card__source">${outletMark(it.source)}</span>
                                <span class="mention-card__timestamp tabular">${timeAgo(it.publishedAt)}${it.state ? ' · ' + escapeHtml(it.state) : ''}</span>
                                <span class="monitor-card__right">
                                    ${it.sentiment ? `<span class="sentiment-tag sentiment-tag--${escapeHtml(it.sentiment.toLowerCase())}">${escapeHtml(it.sentiment)}</span>` : '<span class="sentiment-tag">Untagged</span>'}
                                    ${riskBadge(it)}
                                    <details class="monitor-menu"><summary aria-label="More actions for this story">•••</summary><span class="monitor-menu__list">
                                        <button type="button" class="link-button" data-action-pitch="${t}">Draft a pitch</button>
                                        <button type="button" class="link-button" data-action-risk="${t}">Plan a response</button>
                                        <button type="button" class="link-button" data-action-search="${t}">Find coverage</button>
                                        ${srcUrl ? `<button type="button" class="link-button" data-action-task-title="${t}" data-action-task-url="${srcUrl}">Create follow-up task</button>` : ''}
                                    </span></details>
                                </span>
                            </div>
                            <div class="monitor-card__body">
                                ${it.imageUrl ? `<img src="${escapeHtml(it.imageUrl)}" alt="" width="96" height="72" class="media-fallback-img feed-card__thumb" data-fallback-source="${escapeHtml(String(it.source || ''))}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : ''}
                                <p class="mention-card__content monitor-card__title"><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.title)}</a></p>
                            </div>
                            <div class="monitor-card__tags">
                                ${it.sector ? `<span class="tag-pill">Sector: ${escapeHtml(it.sector)}</span>` : ''}
                                ${it.audience ? `<span class="tag-pill">Audience: ${escapeHtml(it.audience)}</span>` : ''}
                                ${obj ? `<span class="tag-pill tag-pill--obj" title="Matches an active objective">Obj: ${escapeHtml(obj)}</span>` : ''}
                            </div>
                            <div class="monitor-card__actions">
                                <button type="button" class="btn btn-outline btn-sm" data-open-claim="${escapeHtml(String(it.id || ''))}">✓ Check as claim</button>
                                <button type="button" class="btn btn-outline btn-sm" data-open-draft="${escapeHtml(String(it.id || ''))}">✎ Draft response</button>
                                ${related.length ? `<button type="button" class="link-button" data-related-toggle aria-expanded="false">↳ ${related.length} related ${related.length === 1 ? 'story' : 'stories'} (${[...new Set(related.map((r: any) => LANG_LABEL[langOf(r.title)]))].join(', ')})</button>` : ''}
                            </div>
                            ${related.length ? `<ul class="monitor-card__related" hidden>${related.map((r: any) => `<li><span class="lang-pill lang-pill--${langOf(r.title)}">${LANG_LABEL[langOf(r.title)]}</span> <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title)}</a> <span class="text-secondary">${escapeHtml(r.source)} · ${timeAgo(r.publishedAt)}</span></li>`).join('')}</ul>` : ''}
                        </div>`;
                    }).join('');
                    wireHeadlineActions(list);
                    list.querySelectorAll<HTMLElement>('[data-related-toggle]').forEach((b) => b.addEventListener('click', () => { const ul = b.closest('.monitor-card')?.querySelector<HTMLElement>('.monitor-card__related'); if (!ul) return; ul.hidden = !ul.hidden; b.setAttribute('aria-expanded', String(!ul.hidden)); }));
                    const byId = new Map<string, any>(data.items.map((x: any) => [String(x.id || ''), x]));
                    const open = (kind: 'claim' | 'draft', id: string) => { const a = byId.get(id); if (a) void openActionDrawer(kind, { title: a.title, url: a.url, source: a.source, language: langOf(a.title), sector: a.sector, audience: a.audience, sentiment: a.sentiment }, { onOpenClaimCheck: (c: string) => { claimCheckPrefill = c; switchView('veritas-claim-view'); }, onOpenComposer: () => switchView('amplify-composer-view') }); };
                    list.querySelectorAll<HTMLElement>('[data-open-claim]').forEach((b) => b.addEventListener('click', () => open('claim', b.dataset.openClaim || '')));
                    list.querySelectorAll<HTMLElement>('[data-open-draft]').forEach((b) => b.addEventListener('click', () => open('draft', b.dataset.openDraft || '')));
                }
                status.textContent = data.lastPull
                    ? `${num(data.total)} articles · ${timeAgo(data.lastPull)}`
                    : 'Waiting for the first collection (every 5 minutes)';
                const count = document.getElementById('monitor-count');
                if (count) count.textContent = `Showing ${num(data.items.length)} article${data.items.length === 1 ? '' : 's'}` + (data.hiddenRoutine ? ` · ${num(data.hiddenRoutine)} routine weather hidden` : '') + (data.hiddenDuplicates ? ` · ${num(data.hiddenDuplicates)} duplicate${data.hiddenDuplicates === 1 ? '' : 's'} grouped` : '');
                return data;
            } catch (e: any) {
                list.innerHTML = stateError('load the feed', e);
                document.getElementById('state-retry')?.addEventListener('click', () => loadFeed());
                return null;
            }
        }


        /** Plain-language search on the feed screen: the request goes to /api/nl-search, and how it was understood is shown before the results. */
        function wireNlSearch(container: HTMLElement) {
            const q = container.querySelector('#nl-query') as HTMLInputElement | HTMLTextAreaElement | null, run = container.querySelector('#nl-run') as HTMLButtonElement | null;
            const status = container.querySelector('#nl-status') as HTMLElement | null, out = container.querySelector('#nl-results') as HTMLElement | null;
            if (!q || !run || !status || !out) return;
            const go = async () => {
                const query = q.value.trim();
                if (query.length < 3) { status.textContent = 'Describe what you want to find.'; return; }
                run.disabled = true; status.textContent = 'Searching…'; out.innerHTML = '';
                try {
                    const r = await readApiJson(await apiFetch('/api/nl-search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, clientId: appState.currentClientId || undefined }) }));
                    if (r.error) throw new Error(r.error);
                    status.textContent = '';
                    const items = (r.results || []).map((x: any) => `<li><a href="${escapeHtml(httpUrl(x.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(x.title)}</a><div class="text-secondary">${escapeHtml(x.source || '')} · ${escapeHtml(x.sentiment || 'Untagged')} · ${escapeHtml(({ en: 'English', ms: 'Bahasa Melayu', zh: 'Chinese', ta: 'Tamil' } as any)[x.language] || '')}</div>${headlineActions(x.title, x.url)}</li>`).join('');
                    out.innerHTML = `<p><strong>Understood as:</strong> ${escapeHtml(r.understood)}.${r.readBy === 'rules' ? ' <span class="text-secondary">(read by simple rules: the AI was unavailable)</span>' : ''}</p>` +
                        (items ? `<p class="text-secondary">${r.total} found${r.truncated ? ' (the newest are searched)' : ''}${r.total > (r.results || []).length ? ', showing the newest ' + r.results.length : ''}.</p><ul class="dash-list">${items}</ul>` : '<p class="text-secondary">Nothing matched. Try fewer topic words, a longer period, or remove the language.</p>') +
                        `<p class="text-secondary" style="font-size:0.8rem;">${escapeHtml(r.note || '')}</p>`;
                    wireHeadlineActions(out);
                } catch (e: any) { status.textContent = ''; out.innerHTML = `<p class="error-message">${escapeHtml(e.message || 'The search could not be run.')}</p>`; }
                run.disabled = false;
            };
            run.addEventListener('click', go);
            q.addEventListener('keydown', (ev: Event) => { const e = ev as KeyboardEvent; if (e.key === 'Enter' && (q instanceof HTMLInputElement || e.ctrlKey || e.metaKey)) { e.preventDefault(); void go(); } });
            container.querySelector('#nl-clear')?.addEventListener('click', () => { q.value = ''; status.textContent = ''; out.innerHTML = ''; q.focus(); });
        }

        function renderSignalFeedView() {
            const container = document.getElementById('signal-feed-view');
            if (!container) return;
            const opt = (items: string[], label: string) => `<option value="">${label}</option>` + items.map(i => `<option value="${escapeHtml(i)}">${escapeHtml(i)}</option>`).join('');
            container.innerHTML = `
                <h2 class="sr-only">Real-Time Feed</h2>
                <div class="monitor-topbar">
                    <div class="toggle-group" id="feed-channel-toggle" role="group" aria-label="Source">
                        <button class="toggle-btn active" data-channel="news" type="button"><span class="brand brand--googlenews" aria-hidden="true"></span>News</button>
                        <button class="toggle-btn" data-channel="social" type="button"><span class="brand brand--youtube" aria-hidden="true"></span>Social</button>
                        <button class="toggle-btn" data-channel="whatsapp" type="button"><span class="brand brand--whatsapp" aria-hidden="true"></span>WhatsApp</button>
                        <button class="toggle-btn" data-channel="facebook" type="button"><span class="brand brand--facebook" aria-hidden="true"></span>Facebook</button>
                        <button class="toggle-btn" data-channel="threads" type="button"><span class="brand brand--threads" aria-hidden="true"></span>Threads</button>
                        <button class="toggle-btn" data-channel="telegram" type="button"><span class="brand brand--telegram" aria-hidden="true"></span>Telegram</button>
                    </div>
                    ${appState.currentClient ? `<span class="client-chip" title="The client the feed is read for">${escapeHtml(appState.currentClient.name)}</span>` : ''}
                    <span class="monitor-status tabular" id="intel-feed-status" role="status">Loading…</span>
                    
                </div>
                <div class="monitor-search-row nl-search">
                    <div class="monitor-search">
                        <input id="nl-query" data-voice type="text" class="input input-bordered w-full" maxlength="300" placeholder="Ask in plain words across EN, BM, 中文, தமிழ்..." aria-label="Ask in plain words">
                    </div>
                    <button id="nl-run" type="button" class="btn btn-primary">Find coverage</button>
                    <button id="nl-clear" type="button" class="btn btn-outline">Clear</button>
                    <span id="nl-status" class="text-secondary" role="status" aria-live="polite"></span>
                </div>
                <div id="nl-results" class="monitor-nl-results"></div>
                <div class="monitor-filter-row">
                    <div class="segmented" role="group" aria-label="Which articles">
                        <button type="button" class="segmented__btn" data-scope="client" aria-pressed="false" title="Only articles that name the client or its watchlist terms">Direct Client Mentions</button>
                        <button type="button" class="segmented__btn" data-scope="broad" aria-pressed="true" title="Articles matched by the state, sector and other filters">Broad Location / Topic</button>
                    </div>
                    <button type="button" class="gfb__chip" id="pill-routine" aria-pressed="true" title="Routine weather and traffic bulletins are hidden, not deleted">Exclude Weather/Alerts ×</button>
                    <span class="monitor-count tabular" id="monitor-count" role="status"></span>
                </div>
                <div class="feed-filters monitor-selects">
                    <select id="feed-filter-sector" aria-label="Filter by sector" class="select select-bordered w-full">${opt(INTEL_SECTORS, 'All sectors')}</select>
                    <select id="feed-filter-sentiment" aria-label="Filter by sentiment" class="select select-bordered w-full">${opt(['Positive', 'Neutral', 'Negative'], 'Any sentiment')}</select>
                    <select id="feed-filter-risk" aria-label="Filter by risk flag" class="select select-bordered w-full"><option value="">All items</option><option value="flagged">Flagged for review</option></select>
                    <select id="feed-filter-state" aria-label="Filter news by state" class="select select-bordered w-full" title="Applies to news: headlines that name the state.">${stateOptionsHtml('', 'All Malaysia')}</select>
                    <select id="feed-filter-audience" aria-label="Filter by stakeholder audience" class="select select-bordered w-full">${opt(INTEL_AUDIENCES, 'All stakeholder audiences')}</select>
                </div>
                <p class="text-secondary" style="margin:0 0 0.6rem;font-size:0.8rem;">Sentiment tags are AI estimates from the headline. Check the story before you act on one. A tag marked <em>reviewed</em> was checked by a person.</p>
                <div class="feed-split">
                    <div class="signal-feed-column" id="intel-feed-list"></div>
                    <aside class="feed-inspector" id="feed-inspector" aria-label="Article inspector" aria-live="polite"><p class="text-secondary">Choose a story on the left to read it here, correct its tags and act on it.</p></aside>
                </div>
            `;
            wireNlSearch(container);
            // Article inspector (wide screens): choosing a story shows it large on the right. The panel is a copy, and every control in it hands its
            // action to the same control on the story itself, so tagging, correcting and sending to Verify or a report work exactly as in the list.
            (() => {
                const list = document.getElementById('intel-feed-list'), pane = document.getElementById('feed-inspector');
                if (!list || !pane) return;
                list.addEventListener('click', (e) => {
                    const t = e.target as HTMLElement;
                    if (t.closest('a, button, select, input, textarea, summary')) return;
                    const card = t.closest<HTMLElement>('.signal-mention-card');
                    if (!card) return;
                    list.querySelectorAll('.signal-mention-card.is-selected').forEach((c) => c.classList.remove('is-selected'));
                    card.classList.add('is-selected');
                    const copy = card.cloneNode(true) as HTMLElement;
                    const from = card.querySelectorAll<HTMLElement>('button, select, input, textarea');
                    copy.querySelectorAll<HTMLElement>('button, select, input, textarea').forEach((el, i) => {
                        const src = from[i];
                        if (!src) return;
                        el.removeAttribute('id');
                        if (el instanceof HTMLButtonElement) el.addEventListener('click', () => src.click());
                        else el.addEventListener('change', () => { (src as HTMLSelectElement).value = (el as HTMLSelectElement).value; src.dispatchEvent(new Event('change', { bubbles: true })); });
                    });
                    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
                    const wide = window.matchMedia('(min-width: 1024px)').matches;
                    if (wide) pane.replaceChildren(copy);
                    else {
                        // on a phone the same panel is a sheet that slides up over the list, with a Close button at its head
                        const close = document.createElement('button'); close.type = 'button'; close.className = 'btn btn-outline feed-inspector__close'; close.textContent = 'Close';
                        close.addEventListener('click', () => pane.classList.remove('is-open'));
                        pane.replaceChildren(close, copy); pane.classList.add('is-open'); close.focus();
                    }
                });
                document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pane.classList.remove('is-open'); });
            })();

            if (!feedStateTouched) feedFilters.state = appState.currentClient?.homeState || '';
            (['sector', 'sentiment', 'audience', 'risk', 'state'] as const).forEach(k => {
                const el = document.getElementById(`feed-filter-${k}`) as HTMLSelectElement;
                el.value = feedFilters[k];
                el.addEventListener('change', () => { feedFilters[k] = el.value; if (k === 'state') feedStateTouched = true; loadFeed(); });
            });
            const syncScope = () => {
                container.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.scope === feedScope)); if (b.dataset.scope === 'client') { b.disabled = !appState.currentClientId; b.title = appState.currentClientId ? b.title : 'Choose a client first'; } });
                const pill = document.getElementById('pill-routine');
                if (pill) { pill.setAttribute('aria-pressed', String(feedHideRoutine)); pill.textContent = feedHideRoutine ? 'Exclude Weather/Alerts ×' : 'Weather/Alerts shown'; }
            };
            if (feedScope === 'client' && !appState.currentClientId) feedScope = 'broad';
            syncScope();
            container.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((b) => b.addEventListener('click', () => { feedScope = b.dataset.scope === 'client' ? 'client' : 'broad'; lsSet('feedScope', feedScope); syncScope(); loadFeed(); }));
            document.getElementById('pill-routine')?.addEventListener('click', () => { feedHideRoutine = !feedHideRoutine; lsSet('feedHideRoutine', feedHideRoutine ? '1' : '0'); syncScope(); loadFeed(); });
            // an ordinary click outside a story's ••• menu closes it
            document.addEventListener('click', (e) => { container.querySelectorAll<HTMLDetailsElement>('.monitor-menu[open]').forEach((m) => { if (!m.contains(e.target as Node)) m.open = false; }); });
            apiFetch('/api/objectives' + (appState.currentClientId ? '?clientId=' + encodeURIComponent(appState.currentClientId) : '')).then((r) => r.json()).then((j) => { feedObjectives = Array.isArray(j.objectives) ? j.objectives : []; if (feedObjectives.length) loadFeed(); }).catch(() => { /* objective badges are an extra */ });
            const syncStateFilter = () => { (document.getElementById('feed-filter-state') as HTMLSelectElement).disabled = feedChannel !== 'news'; };
            syncStateFilter();
            document.querySelectorAll('#feed-channel-toggle .toggle-btn').forEach(b => {
                b.classList.toggle('active', (b as HTMLElement).dataset.channel === feedChannel);
                b.addEventListener('click', () => {
                    const ch = (b as HTMLElement).dataset.channel; feedChannel = ch === 'social' ? 'social' : ch === 'whatsapp' ? 'whatsapp' : ch === 'facebook' ? 'facebook' : ch === 'threads' ? 'threads' : ch === 'telegram' ? 'telegram' : 'news';
                    document.querySelectorAll('#feed-channel-toggle .toggle-btn').forEach(x => x.classList.toggle('active', x === b));
                    syncStateFilter();
                    loadFeed();
                });
            });

            // Always show what is stored, and re-read it every minute while the feed is open. The app collects the news itself every 5 minutes.
            if (appState.signalFeedIntervalId) clearInterval(appState.signalFeedIntervalId);
            appState.signalFeedIntervalId = setInterval(() => {
                const view = document.getElementById('signal-feed-view');
                if (!view || view.classList.contains('view-hidden') || document.hidden) return;
                void loadFeed();
            }, FEED_POLL_MS);
            void loadFeed();
        }




        function renderAmplifyCommsView() {
            const container = document.getElementById('amplify-comms-view');
            if (!container) return;
            container.innerHTML = `
                 <div class="view-header">
                    <div>
                        <h2>Strategic Influence & Comms Suite</h2>
                        <p class="text-secondary">AI-assisted content ideas, drafted for human review.</p>
                    </div>
                </div>
                <div class="amplify-grid">
                     <div class="card">
                         <div class="card-body pb-0"><h3>AI Content Engine</h3></div>
                         <div class="card-body">
                            <div class="form-control">
                                <label for="content-angle-select">Select Content Angle</label>
                                <select id="content-angle-select" class="select select-bordered w-full">
                                    <option value="innovation">Highlight Innovation</option>
                                    <option value="community">Focus on Community</option>
                                    <option value="sustainability">Emphasize Sustainability</option>
                                </select>
                            </div>
                            <button id="generate-content-button" class="btn btn-primary">Generate Content Ideas</button>
                            <div id="content-ideas-container" class="content-engine-grid" style="margin-top: 1.5rem; opacity: 0;">
                                <!-- content generated here -->
                            </div>
                        </div>
                    </div>
                </div>
            `;

            document.getElementById('generate-content-button')?.addEventListener('click', handleGenerateContent);
        }
        
        async function handleGenerateContent() {
            const angle = (document.getElementById('content-angle-select') as HTMLSelectElement).value;
            const container = document.getElementById('content-ideas-container');
            if (!angle || !container || !appState.currentClient) { showToast('Add a client first, so the draft is written for them.', 'error'); return; }

            container.style.opacity = '1';
            container.innerHTML = `<div class="spinner"></div>`;

            try {
                const prompt = `
                    You are a public relations content strategist. For the client "${appState.currentClient?.name || 'the organisation'}", generate content ideas based on the angle: "${angle}".
                    Provide two distinct ideas.
                    Return a single valid JSON object with two keys:
                    1. "pressRelease": A creative headline and one-sentence summary for a press release.
                    2. "socialMediaPost": A short, engaging social media post text suitable for LinkedIn or Facebook.
                `;
                const ideas = await generateJson(prompt);

                container.innerHTML = `
                    <div>
                        <h5>Press Release Angle</h5>
                        <p>"${ideas.pressRelease}"</p>
                    </div>
                    <div>
                        <h5>Social Media Post</h5>
                        <p>"${ideas.socialMediaPost}"</p>
                    </div>
                `;
            } catch (e) {
                container.innerHTML = aiFailure('generate content ideas', e);
            }
        }


        // --- Helper & Utility Functions ---

        /** Optional extras for a report: a line under the title, what period or scope it covers, and notes for its last page. */
        interface PdfOptions { subtitle?: string; scope?: string; notes?: string[] }

        /**
         * Builds a detailed PDF report from the results on screen: a cover page (organisation, client, date, reference and a contents list
         * with page numbers), the results with each card kept whole on its page, a running header and "Page X of N" footer, and an
         * "About this report" page on method and limits. The results are drawn once in light colours with the buttons left out, then cut
         * card by card (see report-layout.ts for how cards are placed on pages). It never says which AI produced anything.
         */
        /** Runs a data-report build behind a button: checks the PDF library is loaded, shows progress, reports success or the error. */
        async function runDataReport(btn: HTMLButtonElement, build: () => void | Promise<void>) {
            if (typeof jspdf === 'undefined') { showToast('The PDF tool has not loaded yet. Try again in a moment.', 'error'); return; }
            const label = btn.innerHTML;
            btn.disabled = true; btn.innerHTML = '<div class="spinner"></div> Building report...';
            await new Promise((r) => setTimeout(r, 0)); // let the button repaint before the work starts
            try { await build(); showToast('Report downloaded.'); }
            catch (e: any) { console.error('data report', e); showToast('Could not build the report: ' + (e?.message || 'try again'), 'error'); }
            finally { btn.disabled = false; btn.innerHTML = label; }
        }
        // Every screen that shows results gets an Export PDF button in its header (the ones that already have their own keep it).
        // The screens build their own headers, so this adds the button after they draw, and puts it back if they draw again.
        const PDF_VIEWS = ['signal-feed-view', 'signal-clippings-view', 'signal-audio-view', 'client-portfolio-view', 'nusapulse-map-view', 'veritas-cases-view', 'aegis-3r-view', 'aegis-reputation-view', 'outreach-pitches-view', 'outreach-contacts-view', 'measure-indicators-view', 'engage-newsroom-view'];
        let pdfScan = 0;
        const addPdfButtons = () => {
            pdfScan = 0;
            for (const id of PDF_VIEWS) {
                const view = document.getElementById(id), head = view?.querySelector<HTMLElement>('.view-header');
                if (!view || !head || view.classList.contains('view-hidden') || head.querySelector('.pdf-auto')) continue;
                if (/pdf/i.test(head.textContent || '')) continue; // the screen has its own PDF button
                const title = (head.querySelector('h2')?.textContent || id).trim();
                const btn = document.createElement('button');
                btn.type = 'button'; btn.className = 'btn btn-outline pdf-auto'; btn.id = 'pdf-auto-' + id; btn.textContent = 'Export PDF';
                btn.addEventListener('click', () => { if (typeof jspdf === 'undefined') { showToast('The PDF tool has not loaded yet. Try again in a moment.', 'error'); return; } void handleGenericPdfExport(id, btn.id, title, { subtitle: 'Exported from the screen' }); });
                head.appendChild(btn);
            }
        };
        new MutationObserver(() => { if (!pdfScan) pdfScan = requestAnimationFrame(addPdfButtons); }).observe(document.body, { childList: true, subtree: true });

        async function handleGenericPdfExport(elementId: string, buttonId: string, reportName: string, options: PdfOptions = {}) {
            const element = document.getElementById(elementId);
            const button = document.getElementById(buttonId) as HTMLButtonElement | null;
            if (!element || !button) return;

            const originalButtonText = button.innerHTML;
            button.innerHTML = '<div class="spinner"></div> Building report...';
            button.disabled = true;
            const sheets: HTMLElement[] = [];

            try {
                // Same page grid as the report kit in report-briefing.ts, so every PDF the app exports shares one layout.
                const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 44, TOP = 64, BOTTOM = 48, GAP = 4;
                const contentW = PAGE_W - 2 * MARGIN;
                const now = new Date();
                const ref = reportReference(now);
                const org = authState.org?.name || '';
                const client = appState.currentClient?.name || '';
                const esc = escapeHtml;

                // 1. Draw the results once, in light colours, without buttons. A very tall page is drawn at a smaller scale so the canvas stays within what browsers allow.
                // The cards are measured on the very copy that is drawn (buttons already hidden, tables already fitted), so what is cut and placed
                // below is exactly what is in the picture. Measuring the live page instead drifted whenever the copy came out a different height.
                const scale = Math.max(1, Math.min(2, 15000 / Math.max(1, element.scrollHeight)));
                const isCard = (n: HTMLElement) => n.classList?.contains('card') || !!n.querySelector?.(':scope > .card');
                let measured: { left: number; top: number; width: number; height: number; title: string }[] = [];
                let rootWidth = Math.max(1, element.getBoundingClientRect().width);
                // The copy is laid out at exactly the live window's width, so it has the same columns as the screen and every chart, which keeps
                // the pixel size it was drawn at, sits in a card of the size it was drawn for. A copy at a fixed 1000px cut charts off on wide
                // screens and squeezed full-width charts into narrow columns on smaller ones.
                const canvas: HTMLCanvasElement = await html2canvas(element, {
                    scale, useCORS: true, backgroundColor: '#ffffff', logging: false, windowWidth: Math.max(320, window.innerWidth),
                    onclone: (doc: Document) => {
                        // A report is always printed in light colours. The theme lives on <html> (data-theme and class) as well as on <body>, and the
                        // dark theme's light text on the report's white page came out as blank or faded pages, so all three are reset.
                        doc.body.classList.remove('dark'); doc.body.classList.add('light');
                        doc.documentElement.classList.remove('dark'); doc.documentElement.setAttribute('data-theme', 'light'); (doc.documentElement.style as any).colorScheme = 'light';
                        doc.querySelectorAll('button, .btn, [data-no-pdf], .headline-menu, .header-actions').forEach((n) => ((n as HTMLElement).style.display = 'none'));
                        const root = doc.getElementById(elementId) as HTMLElement | null;
                        flattenModernColors(doc, root);
                        if (!root) return;
                        // Pills print as plain rounded labels: the page's tall line-height pushed their text to the bottom edge of the pill.
                        root.querySelectorAll<HTMLElement>('.sentiment-tag').forEach((t) => { t.style.display = 'inline-block'; t.style.lineHeight = '1.3'; t.style.padding = '3px 10px'; t.style.margin = '0 4px 4px 0'; t.style.fontSize = '12px'; t.style.borderRadius = '999px'; });
                        // Nothing may scroll or hide inside a picture: a scrolling table shows in full, fitted to its card, and long words wrap.
                        const view = doc.defaultView!;
                        root.querySelectorAll<HTMLElement>('*').forEach((n) => { const o = view.getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') { n.style.overflow = 'visible'; n.style.maxWidth = '100%'; } });
                        root.querySelectorAll<HTMLElement>('table').forEach((t) => { t.style.width = '100%'; t.style.tableLayout = 'fixed'; });
                        root.querySelectorAll<HTMLElement>('td, th, li, p, a, strong, h2, h3, h4').forEach((c) => { c.style.overflowWrap = 'break-word'; }); // whole words move to the next line; only a word too long for its box is split
                        root.querySelectorAll<HTMLElement>('img, svg, canvas').forEach((i) => { i.style.maxWidth = '100%'; });
                        // The copy replays the page's entry animations, so cards were caught half faded in: everything is shown in its final state.
                        const still = doc.createElement('style');
                        still.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }';
                        doc.head.appendChild(still);
                        // A card with nothing to report (still loading, or "No summary available") is left out rather than printed empty.
                        root.querySelectorAll<HTMLElement>('.card').forEach((c) => {
                            const body = Array.from(c.querySelectorAll<HTMLElement>('.card-body')).filter((b) => !b.querySelector('h2, h3, h4'));
                            const text = body.map((b) => b.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
                            if (body.length && !body.some((b) => b.querySelector('svg, canvas, img, table, li')) && /^(Loading…?|No summary available\.?|Summary unavailable\.?|Nothing yet\.?)?$/i.test(text)) c.style.display = 'none';
                        });
                        const rb0 = root.getBoundingClientRect();
                        const measure = () => {
                            const rb = root.getBoundingClientRect();
                            return { rb, nodes: blockNodes<HTMLElement>(root, (n) => Array.from(n.children) as HTMLElement[], isCard).map((n) => {
                                const r = n.getBoundingClientRect(), heading = n.querySelector('h2, h3, h4');
                                return { n, left: r.left - rb.left, top: r.top - rb.top, width: r.width, height: r.height, title: (heading?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80) };
                            }).filter((m) => m.height > 2 && m.width > 2) };
                        };
                        // A card left alone in its row and narrower than the page (its neighbours are hidden from the report, like the map) is
                        // stretched across the row, so it does not print as a strip beside empty space.
                        let m1 = measure();
                        const full = Math.max(1, rb0.width);
                        rowGroups(m1.nodes).forEach((row) => {
                            if (row.length !== 1 || m1.nodes[row[0]].width > full * 0.7) return;
                            const n = m1.nodes[row[0]].n;
                            n.style.gridColumn = '1 / -1'; n.style.gridArea = 'auto / 1 / auto / -1'; n.style.width = 'auto'; n.style.maxWidth = 'none'; n.style.justifySelf = 'stretch'; n.style.flex = '1 1 100%';
                        });
                        m1 = measure();
                        rootWidth = Math.max(1, m1.rb.width);
                        // Cards that share a row on screen print as one strip across the page, side by side as they appear.
                        measured = rowGroups(m1.nodes).map((row) => unionRect(row.map((i) => m1.nodes[i])));
                    },
                });

                // 2. Cut it into blocks (cards) and place them on pages.
                const baseScale = contentW / rootWidth;
                const blocks = measured.map((m) => {
                    // Never wider than the text area, every row at about the same size, and never enlarged past 0.8pt per screen pixel (a little
                    // over true size), so a report exported from a phone's narrow screen does not print in huge type.
                    const ptPerPx = Math.min(contentW / Math.max(1, m.width), baseScale * 1.08, 0.8);
                    return { x: m.left * scale, y: m.top * scale, w: m.width * scale, h: m.height * scale, ptPerPx, height: m.height * ptPerPx, title: m.title };
                });
                if (!blocks.length) { // the copy could not be measured: place the whole picture as one block rather than nothing
                    const ptPerPx = contentW / Math.max(1, canvas.width / scale);
                    blocks.push({ x: 0, y: 0, w: canvas.width, h: canvas.height, ptPerPx, height: (canvas.height / scale) * ptPerPx, title: '' });
                }
                // A tall card is cut between lines, never through one: look up from the page end for a row with nothing on it.
                const ctx2d = canvas.getContext('2d');
                const snap = (bi: number, fromPt: number, wantPt: number) => {
                    if (!ctx2d) return wantPt;
                    const b = blocks[bi];
                    const pxPerPt = scale / b.ptPerPx;
                    const startPx = b.y + fromPt * pxPerPt, wantPx = Math.floor(wantPt * pxPerPt);
                    const inset = Math.ceil(6 * scale), width = Math.max(1, Math.floor(b.w) - 2 * inset); // skip the card's own border and rounded corners
                    for (let r = wantPx; r > wantPx * 0.7; r--) {
                        const y = Math.floor(startPx + r);
                        if (y < 0 || y >= canvas.height) continue;
                        const row = ctx2d.getImageData(Math.floor(b.x) + inset, y, width, 1).data;
                        // Blank means one flat colour across the row (a tinted card counts), not only white: a row of near-identical pixels has no text on it.
                        let blank = true;
                        for (let i = 4; i < row.length; i += 8) { if (Math.abs(row[i] - row[0]) > 10 || Math.abs(row[i + 1] - row[1]) > 10 || Math.abs(row[i + 2] - row[2]) > 10) { blank = false; break; } }
                        if (blank) return r / pxPerPt;
                    }
                    return wantPt;
                };
                const { placements, pages: bodyPages } = paginate(blocks, { pageHeight: PAGE_H, top: TOP, bottom: BOTTOM, gap: GAP }, snap);
                // 3. The cover and the About page are written as HTML and drawn like the results, so any client name prints correctly. An A4 sheet at
                // 96 dpi is 794 x 1123 px. If their content is longer than one sheet it flows onto more sheets, kept whole by block, and never cut off.
                const SHEET_H = 1123, SHEET_PAD = 72, usablePx = SHEET_H - 2 * SHEET_PAD;
                const row = (k: string, v: string) => (v ? `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>` : '');
                const coverHtml = (toc: { title: string; page: number }[]) => `
                    <div class="pdf-accent"></div>
                    <div class="pdf-brand"><img class="pdf-brand__logo" src="${LOGO_PNG}" alt="">PRVAIL</div>
                    <p class="pdf-kicker">Communications intelligence report</p>
                    <h1>${esc(reportName)}</h1>
                    ${options.subtitle ? `<p class="pdf-sub">${esc(options.subtitle)}</p>` : ''}
                    <table class="pdf-meta">${row('Organisation', org)}${row('Client', client)}${row('Scope', options.scope || '')}${row('Generated', formatStamp(now))}${row('Reference', ref)}</table>
                    <h2>Contents</h2>
                    <ol class="pdf-toc">${toc.map((t) => `<li><span>${esc(t.title)}</span><i></i><b>${t.page}</b></li>`).join('')}</ol>
                    <p class="pdf-foot">Every figure in this report comes from coverage collected and stored by PRVAIL, and can be traced to its source in the application. Quote the reference above when asking about this report.</p>`;
                const aboutNotes = (options.notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
                const aboutHtml = `
                    <div class="pdf-accent"></div>
                    <div class="pdf-brand"><img class="pdf-brand__logo" src="${LOGO_PNG}" alt="">PRVAIL</div>
                    <h1>About this report</h1>
                    <h2>Where the data comes from</h2>
                    <p>Coverage is collected from Malaysian news outlets and stored with a link to the original article. Counts, shares and trends are calculated from that stored coverage for the period shown on each page.</p>
                    <h2>How tags are assigned</h2>
                    <p>Sector, sentiment and audience labels are assigned automatically by AI from headlines. They can be wrong. Where your team has reviewed a tag, the correction is used in your own figures.</p>
                    <h2>How to read the measures</h2>
                    <p>Measures follow the AMEC Barcelona Principles V4.0: outputs, outcomes and impact are reported separately, and no advertising value equivalents (AVEs) are used. Sentiment describes the tone of an article, not the opinion of an audience. Small samples swing widely, so the sample size is shown beside measured values.</p>
                    <h2>Limits to keep in mind</h2>
                    <ul><li>Coverage is mainly news. It is not public opinion and not polling.</li><li>An AI opinion is not proof. It reports only what it can locate, and a clean result does not mean something is authentic or true.</li>${aboutNotes}</ul>
                    <h2>This report</h2>
                    <p>Reference ${esc(ref)}. Generated ${esc(formatStamp(now))}${org ? ` for ${esc(org)}` : ''}. Confidential: prepared for the organisation named above.</p>`;
                const flow = (html: string) => {
                    const div = document.createElement('div');
                    div.className = 'pdf-sheet pdf-sheet--flow';
                    div.innerHTML = html;
                    document.body.appendChild(div);
                    sheets.push(div);
                    const kids = Array.from(div.children) as HTMLElement[];
                    const heights = kids.map((k) => { const cs = getComputedStyle(k); return k.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0); });
                    return { div, kids, groups: packPages(heights, usablePx).pages };
                };
                const pageCount = (html: string) => { const f = flow(html); f.div.remove(); return f.groups.length; };
                const sheetPages = async (html: string): Promise<HTMLCanvasElement[]> => {
                    const { div, kids, groups } = flow(html);
                    const full: HTMLCanvasElement = await html2canvas(div, { scale: 2, backgroundColor: '#ffffff', logging: false, windowWidth: 794, onclone: (doc: Document) => flattenModernColors(doc, doc.body) });
                    const k = full.width / 794; // canvas pixels per css pixel
                    return groups.map((g) => {
                        const first = kids[g[0]], last = kids[g[g.length - 1]];
                        const top = first ? first.offsetTop - (parseFloat(getComputedStyle(first).marginTop) || 0) : 0;
                        const srcH = first && last ? Math.max(1, last.offsetTop + last.offsetHeight + 8 - top) : 1; // a few pixels of room: the last line of text was cut in half
                        const fit = Math.min(1, usablePx / srcH); // a block taller than a whole sheet is shrunk to fit, never cut
                        const page = document.createElement('canvas');
                        page.width = Math.round(794 * k); page.height = Math.round(SHEET_H * k);
                        const c = page.getContext('2d')!;
                        c.fillStyle = '#ffffff'; c.fillRect(0, 0, page.width, page.height);
                        c.drawImage(full, 0, top * k, full.width, srcH * k, 0, SHEET_PAD * k, full.width * fit, srcH * k * fit);
                        return page;
                    });
                };
                // The contents list needs page numbers, which depend on how many sheets the cover takes, which depends on the list: the list's height
                // does not change with the numbers, so count the sheets first, then write the real numbers.
                const draft = contents(blocks, placements, 1).slice(0, 16);
                draft.push({ title: 'About this report', page: 0 });
                const coverPages = pageCount(coverHtml(draft));
                const toc = contents(blocks, placements, coverPages).slice(0, 16);
                toc.push({ title: 'About this report', page: coverPages + bodyPages + 1 });
                const coverSheets = await sheetPages(coverHtml(toc));
                const aboutSheets = await sheetPages(aboutHtml);
                const total = coverSheets.length + bodyPages + aboutSheets.length;

                // 4. Assemble the pages: strict A4 (595.28 x 841.89 pt). Every picture is kept inside the margins and above the footer.
                const pdf = new jspdf.jsPDF({ orientation: 'p', unit: 'pt', format: 'a4', compress: true });
                pdf.setProperties({ title: `${reportName}${client ? ' - ' + client : ''}`, subject: 'PRVAIL report', author: org || 'PRVAIL', creator: 'PRVAIL', keywords: ref });
                const fullPage = (c: HTMLCanvasElement) => pdf.addImage(c.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, PAGE_W, PAGE_H);
                for (let p = 2; p <= total; p++) pdf.addPage();
                coverSheets.forEach((c, i) => { pdf.setPage(i + 1); fullPage(c); });
                for (const pl of placements) {
                    const b = blocks[pl.block];
                    const srcY = b.y + pl.sliceFrom / b.ptPerPx * scale, srcH = pl.sliceHeight / b.ptPerPx * scale;
                    const slice = document.createElement('canvas');
                    slice.width = Math.max(1, Math.round(b.w)); slice.height = Math.max(1, Math.round(srcH));
                    const ctx = slice.getContext('2d')!;
                    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, slice.width, slice.height);
                    ctx.drawImage(canvas, b.x, srcY, b.w, srcH, 0, 0, slice.width, slice.height);
                    pdf.setPage(pl.page + coverSheets.length);
                    const w = Math.min(contentW, (b.w / scale) * b.ptPerPx), h = Math.min(pl.sliceHeight, PAGE_H - BOTTOM - pl.y);
                    pdf.addImage(slice.toDataURL('image/jpeg', 0.95), 'JPEG', MARGIN, pl.y, w, h);
                }
                aboutSheets.forEach((c, i) => { pdf.setPage(coverSheets.length + bodyPages + i + 1); fullPage(c); });

                // Running header and footer on every page after the cover: the same as the report kit (report-briefing.ts, Kit.finish).
                const MUTED: [number, number, number] = [100, 116, 139], LINE: [number, number, number] = [226, 232, 240], AMBER: [number, number, number] = [245, 158, 11];
                for (let p = 1; p <= total; p++) {
                    pdf.setPage(p);
                    if (p > coverSheets.length) {
                        pdf.addImage(LOGO_PNG, 'PNG', MARGIN, 24, 20, 20 * LOGO_RATIO); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.setTextColor(...AMBER); pdf.text('PRVAIL', MARGIN + 25, 34);
                        pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...MUTED); pdf.text(client ? `${reportName}  ·  ${client}` : reportName, PAGE_W - MARGIN, 34, { align: 'right', maxWidth: PAGE_W - 2 * MARGIN - 70 });
                        pdf.setDrawColor(...LINE); pdf.setLineWidth(0.5); pdf.line(MARGIN, 42, PAGE_W - MARGIN, 42);
                    }
                    pdf.setDrawColor(...LINE); pdf.setLineWidth(0.5); pdf.line(MARGIN, PAGE_H - 36, PAGE_W - MARGIN, PAGE_H - 36);
                    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(...MUTED);
                    pdf.text(`Ref ${ref}`, MARGIN, PAGE_H - 24); pdf.text(org ? `Confidential  ·  ${org}` : 'Confidential', PAGE_W / 2, PAGE_H - 24, { align: 'center', maxWidth: PAGE_W - 2 * MARGIN - 200 }); pdf.text(`Page ${p} of ${total}`, PAGE_W - MARGIN, PAGE_H - 24, { align: 'right' });
                }
                try { const outline = (pdf as any).outline; if (outline) { outline.add(null, reportName, { pageNumber: 1 }); toc.filter((t) => t.page > 0 && t.title !== reportName).forEach((t) => outline.add(null, t.title, { pageNumber: Math.min(total, t.page) })); } } catch { /* bookmarks are a convenience */ }
                pdf.save(reportFileName(reportName, client, now));
                void apiFetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'report_export', label: String(reportName).slice(0, 40) }) }).catch(() => { /* counting must never get in the way of a report */ });
            } catch (error) {
                console.error('PDF export failed', error);
                showToast('Failed to export PDF.', 'error');
            } finally {
                sheets.forEach((s) => s.remove());
                button.innerHTML = originalButtonText;
                button.disabled = false;
            }
        }

        /**
         * Handles the content verification process.
         */
        async function handleVerifyContent() {
            const inputElement = document.getElementById('content-verification-input') as HTMLTextAreaElement;
            const button = document.getElementById('verify-content-button') as HTMLButtonElement;
            const resultsContainer = document.getElementById('vetting-results-container');
            const exportButton = document.getElementById('export-vetting-pdf-button');

            if (!inputElement || !button || !resultsContainer) return;
            const content = inputElement.value.trim();
            if (!content) return;

            const originalButtonText = button.innerText;
            button.disabled = true;
            button.innerHTML = '<div class="spinner"></div> Analyzing...';
            resultsContainer.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>AI is analyzing the content for potential risks...</p></div>`;
            if (exportButton) exportButton.style.display = 'none';

            try {
                const clientName = appState.currentClient?.name || 'a Malaysian company';
                const orgName = (authState.org && authState.org.name) || 'the agency';
                const prompt = `
                    You are a senior disinformation and reputation-risk analyst for Malaysia. Analyse the content below as it may relate to ${clientName}.
                    Judge only what the text says. Do not invent facts, sources or numbers, and label every inference as an inference. Never state that something is false unless the text itself shows it.
                    Content: "${content}"

                    Return a single valid JSON object with these keys:
                    1.  "riskScore": integer 0 to 100 for overall risk to ${clientName}.
                    2.  "scoreJustification": 2 to 3 sentences naming the specific phrases or features that drove the score.
                    3.  "overallAssessment": a paragraph on the content's potential for 'fitnah' or disinformation, and who is likely to be hurt by it.
                    4.  "recommendedAction": ONE concrete sentence for the communications team at ${orgName} acting for ${clientName}. It must name ${clientName} and tie to something specific in the content. Never a bare label like "Monitor closely".
                    5.  "keyClaims": 2 to 6 objects, each with "claim" (the factual assertion, in plain words), "verifiability" ("Checkable", "Partly checkable" or "Opinion or rumour") and "howToCheck" (the specific record, body or source that could confirm or refute it).
                    6.  "manipulationSignals": 0 to 6 objects, each with "signal" (for example emotional trigger, false urgency, anonymous authority, out-of-context quote, us-versus-them framing, forwarded-as-received) and "evidence" (the exact words that show it).
                    7.  "complianceChecks": an array of exactly 5 objects in this order: "Racial Sensitivity", "Religious Sensitivity", "Political Neutrality", "Defamation and fitnah risk", "Privacy and personal data". Each has "checkName", "severity" ("None", "Low", "Medium" or "High") and "details" (one or two sentences naming what in the text triggers it, or "Nothing seen.").
                    8.  "propagation": { "viralityScore": integer 0 to 100, "reachEstimate": integer, "keyAmplifier": the most likely type of account to spread it, "timescale": time to peak, "reasoning": one sentence on why }.
                    9.  "responseOptions": 3 objects, each with "option" ("Stay silent and monitor", "Correct quietly" or "Public rebuttal" in that order), "when" (the situation in which it is the right call) and "risk" (the main downside).
                    10. "verificationSteps": 3 to 5 concrete steps a person should take before responding, most important first.
                    11. "confidence": "Low", "Medium" or "High", and "limitations": one sentence on what cannot be judged from the text alone.
                `;

                const result = await generateJson(prompt);
                appState.latestVerificationResult = result;
                
                // Cache the propagation data for the other view
                const propagationCacheKey = `${appState.currentClientId}-veritasPropagation`;
                appState.cache[propagationCacheKey] = result.propagation;

                renderVettingResults(result);
                if (exportButton) exportButton.style.display = 'inline-flex';

            } catch (error) {
                console.error("Content verification failed", error);
                resultsContainer.innerHTML = `<div class="empty-state">
                    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                    <h3>Analysis Failed</h3>
                    ${aiFailure('process the content', error)}
                </div>`;
            } finally {
                button.disabled = false;
                button.innerText = originalButtonText;
            }
        }
        
        /**
         * Renders the results of the content verification.
         * @param data The analysis data from the API.
         */
        function renderVettingResults(data: any) {
            const container = document.getElementById('vetting-results-container');
            if (!container) return;

            const asArr = (v: any) => (Array.isArray(v) ? v : []).filter((x: any) => x && typeof x === 'object');
            const P = plainText;
            const claims = asArr(data.keyClaims), signals = asArr(data.manipulationSignals), options = asArr(data.responseOptions);
            const steps = plainList(data.verificationSteps, 6);
            const confidenceLine = [P(data.confidence) ? `${P(data.confidence)} confidence.` : '', P(data.limitations)].filter(Boolean).join(' ');
            const detailHtml = (claims.length || signals.length || options.length || steps.length || confidenceLine) ? `
                <div class="vf-detail" style="margin-top:1.25rem;display:grid;gap:1.25rem;">
                    ${claims.length ? `<section><h4>Claims in the content</h4><div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Claim</th><th>Can it be checked</th><th>How to check</th></tr></thead><tbody>${claims.map((c: any) => `<tr><td>${escapeHtml(P(c.claim))}</td><td>${escapeHtml(P(c.verifiability))}</td><td>${escapeHtml(P(c.howToCheck))}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
                    ${signals.length ? `<section><h4>Manipulation signals</h4><ul>${signals.map((x: any) => `<li><strong>${escapeHtml(P(x.signal))}.</strong> ${escapeHtml(P(x.evidence))}</li>`).join('')}</ul></section>` : ''}
                    ${options.length ? `<section><h4>Response options</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:.75rem;">${options.map((o: any) => `<div class="card"><div class="card-body"><strong>${escapeHtml(P(o.option))}</strong><p><em>Right when</em> ${escapeHtml(P(o.when))}</p><p class="text-secondary"><em>Main risk</em> ${escapeHtml(P(o.risk))}</p></div></div>`).join('')}</div></section>` : ''}
                    ${steps.length ? `<section><h4>Check before you respond</h4><ol>${steps.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ol></section>` : ''}
                    ${confidenceLine ? `<p class="text-secondary">${escapeHtml(confidenceLine)}</p>` : ''}
                </div>` : '';
            const complianceHtml = (Array.isArray(data.complianceChecks) ? data.complianceChecks : []).map((check: any) => `
                <div class="compliance-card compliance-card--${String(check.severity).toLowerCase().replace(/[^a-z-]/g, '')}">
                    <div class="compliance-card-body pb-0">
                        <span class="compliance-card__title">${escapeHtml(String(check.checkName))}</span>
                        <span class="compliance-card__severity">${escapeHtml(String(check.severity))}</span>
                    </div>
                    <p>${escapeHtml(String(check.details))}</p>
                </div>
            `).join('');

            const esc = escapeHtml;
            const band = data.riskScore > 70 ? 'High' : data.riskScore > 40 ? 'Medium' : 'Low';
            const tone = data.riskScore > 70 ? 'high' : data.riskScore > 40 ? 'medium' : 'low';
            const firstRun = (() => { try { return localStorage.getItem('narrativeSeen') !== '1'; } catch { return true; } })();
            try { localStorage.setItem('narrativeSeen', '1'); } catch { /* ok */ }
            container.innerHTML = `
                <div class="card vf-result">
                    <div class="card-body">
                        ${aiDraftHeader('This risk reading')}
                        <div class="vf-verdict compliance-card compliance-card--${tone}">
                            <div class="compliance-card-body pb-0"><span class="compliance-card__title"><span class="num">${esc(String(data.riskScore))}</span> / 100 · ${band} risk</span></div>
                            <p>${esc(String(data.overallAssessment || ''))}</p>
                        </div>
                        <p class="vf-guard" role="note">${unverifiedBadge('Suggestions, not findings')} Items the AI flags are for a person to check. Nothing is hidden or reported automatically.</p>
                        <div class="vf-grid">
                            <section class="vf-col" aria-label="Why this score and what to do">
                                <h4>Why this score</h4>
                                <p>${esc(String(data.scoreJustification || ''))}</p>
                                <h4 style="margin-top:1rem;">Recommended action</h4>
                                <p><strong>${esc(String(data.recommendedAction || ''))}</strong></p>
                            </section>
                            <section class="vf-col" aria-label="Compliance and sensitivity checks">
                                <h4>Compliance &amp; sensitivity checks</h4>
                                ${complianceHtml}
                            </section>
                        </div>
                        ${detailHtml}
                        <div class="vf-actions" data-no-pdf>
                            <button type="button" class="btn btn-outline" id="nr-to-holding">Draft holding statement in Protect</button>
                            <button type="button" class="btn btn-outline" id="nr-to-claim">Check as a claim</button>
                        </div>
                        <details class="how-to-read text-secondary"${firstRun ? ' open' : ''}><summary><strong>How to read this check</strong></summary><p role="note">The AI reads the text you pasted for scam, impersonation, racial or religious hate, political bias and other harm, and gives a risk score. It does not look anything up and it can be wrong. Use it to decide what to check next, then confirm with the original sources before you respond.</p></details>
                    </div>
                </div>
            `;
            const pasted = (document.querySelector('#vetting-content-input, .veritas-grid textarea') as HTMLTextAreaElement | null)?.value || '';
            document.getElementById('nr-to-holding')?.addEventListener('click', () => goToAndFill('aegis-scenario-view', () => {
                const t = document.getElementById('scenario-title-input') as HTMLInputElement | null, d = document.getElementById('scenario-details-input') as HTMLTextAreaElement | null; if (!t || !d) return false;
                t.value = 'Content circulating about ' + (appState.currentClient?.name || 'the organisation');
                d.value = `Narrative Integrity read this as ${band.toLowerCase()} risk (${data.riskScore}/100). Recommended: ${data.recommendedAction}. Prepare a holding statement and next steps.`; d.focus(); return true;
            }));
            document.getElementById('nr-to-claim')?.addEventListener('click', () => goToAndFill('veritas-claim-view', () => {
                const box = document.querySelector<HTMLTextAreaElement>('.claim-input'); if (!box) return false;
                box.value = pasted.slice(0, 500); box.dispatchEvent(new Event('input', { bubbles: true })); box.focus(); return true;
            }));
        }
        
        /**
         * Handles the image analysis process.
         */
        async function handleImageAnalysis() {
                        const button = document.getElementById('analyze-image-button') as HTMLButtonElement;
            const resultsContainer = document.getElementById('image-analysis-results-container');
            const exportButton = document.getElementById('export-vi-pdf-button');

            if (!appState.uploadedImageData || !button || !resultsContainer) return;

            const originalButtonText = button.innerText;
            button.disabled = true;
            button.innerHTML = '<div class="spinner"></div> Analyzing...';
            resultsContainer.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>AI is analyzing the image...</p></div>`;
            if (exportButton) exportButton.style.display = 'none';

            try {
                const prompt = IMAGE_ANALYSIS_PROMPT;

                const result = await generateJson(prompt, [
                    { mimeType: appState.uploadedImageData.mimeType, data: appState.uploadedImageData.data }
                ]);
                
                // Combine original image with the result for display
                const finalResult = {
                    ...result,
                    imageUrl: appState.uploadedImageData.url
                };

                renderImageAnalysisResults(finalResult);
                if (exportButton) exportButton.style.display = 'inline-flex';

            } catch (error) {
                console.error("Image analysis failed", error);
                resultsContainer.innerHTML = `<div class="empty-state">
                    <h3>Analysis Failed</h3>
                    <p class="error-message">Could not analyze the image: ${escapeHtml((error as Error)?.message || 'the service is unavailable')}</p>
                </div>`;
            } finally {
                button.disabled = false;
                button.innerText = originalButtonText;
            }
        }
        
        /**
         * Renders the results of the image analysis.
         */
        function renderImageAnalysisResults(data: any) {
            const container = document.getElementById('image-analysis-results-container');
            if (!container) return;

            // The model does not always follow the requested shape, so normalise before rendering (image-report.ts).
            const r = normaliseImageReport(data);
            const imageUrl = data.imageUrl || appState.uploadedImageData?.url || '';
            lastVisual = { ...r, imageUrl };
            const brandSafety = r.brandSafety;
            const chips = (items: string[], empty: string) => items.length ? items.map((t) => `<span class="sentiment-tag sentiment-tag--neutral" style="background-color: var(--info-bg); color: var(--info);">${escapeHtml(t)}</span>`).join(' ') : `<span class="text-secondary">${empty}</span>`;
            const bullets = (items: string[]) => items.length ? `<ul>${items.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : '<p class="text-secondary">None given.</p>';
            const sevClass = (s: string) => s === 'High' ? 'high' : s === 'Medium' ? 'medium' : s === 'Low' ? 'low' : 'safe';
            const checksHtml = r.riskChecks.length ? `<div style="display:grid;gap:8px;">${r.riskChecks.map((c) => `
                <div class="compliance-card compliance-card--${sevClass(c.severity)}"><div class="compliance-card-body pb-0">
                    <span class="compliance-card__title">${escapeHtml(c.check)}</span><span class="compliance-card__severity">${c.severity}</span></div>
                    <div class="compliance-card-body"><p>${escapeHtml(c.details)}</p></div></div>`).join('')}</div>` : '<p class="text-secondary">The model did not return the detailed checks.</p>';
            const section = (title: string, body: string, badge = false) => `<div class="ai-report-section"><h4>${title}${badge ? ' ' + estimateBadge() : ''}</h4>${body}</div>`;

            container.innerHTML = `
                <div class="ai-report-header">
                    <h3>Visual Intelligence Report</h3>
                    ${aiDraftHeader('The description and brand-safety rating')}
                </div>
                <div class="card" style="margin-bottom: 1.5rem;">
                    <img src="${escapeHtml(imageUrl)}" alt="Analyzed image" style="width: 100%; height: auto; border-bottom: 1px solid var(--border-color); background: var(--surface-light);" class="media-fallback-img" data-fallback-source=""  />
                    <div class="card-body">
                        ${section('AI Summary', `<p>${escapeHtml(r.description)}</p>${r.people ? `<p class="text-secondary">${escapeHtml(r.people)}</p>` : ''}`, true)}
                    </div>
                </div>
                <div class="card">
                    <div class="card-body pb-0"><h4>Analysis Details</h4></div>
                    <div class="card-body">
                        ${section('Identified Objects & Concepts', `<div style="display: flex; flex-wrap: wrap; gap: 8px;">${chips(r.objects, 'No objects were identified.')}</div>`)}
                        ${r.text.length ? section('Text seen in the image', `<div style="display: flex; flex-wrap: wrap; gap: 8px;">${chips(r.text, '')}</div>`) : ''}
                        ${section('Brand Safety Assessment', `
                            <div class="compliance-card compliance-card--${brandSafety.toLowerCase()}">
                                <div class="compliance-card-body pb-0"><span class="compliance-card__title">Risk Level</span><span class="compliance-card__severity">${brandSafety}</span></div>
                            </div>${r.reasoning ? `<p>${escapeHtml(r.reasoning)}</p>` : ''}`, true)}
                        ${section('Risk checks', checksHtml, true)}
                        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1rem;">
                            ${section('Suitable for', bullets(r.suitableFor))}${section('Avoid using for', bullets(r.avoidFor))}
                        </div>
                        ${r.actions.length ? section('Recommended actions', `<ol>${r.actions.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ol>`) : ''}
                        ${r.confidence || r.limitations ? section('Confidence and limits', `<p>${r.confidence ? `<strong>${r.confidence} confidence.</strong> ` : ''}${escapeHtml(r.limitations)}</p>`) : ''}
                    </div>
                </div>
            `;
        }

        /**
         * Displays a toast notification.
         * @param message The message to display.
         * @param type The type of toast ('success' or 'error').
         */
        function showToast(message: string, type: 'success' | 'error' = 'success') {
            const container = document.getElementById('toast-container');
            if (!container) return;
            const toast = document.createElement('div');
            toast.className = `toast toast--${type}`;
            if (type === 'error') toast.setAttribute('role', 'alert');
            toast.textContent = message;
            container.appendChild(toast);
            setTimeout(() => {
                toast.remove();
            }, 4000);
        }

        aiNotice.handler = (n) => showToast(n > 0 ? `AI draft grounded in ${n} recent real headlines. Review before use.` : 'AI draft with no matching live headlines. Review before use.');

        /** Keeps keyboard focus inside an open dialog, moves focus in on open, and returns it on close. */
        function trapDialogFocus(overlay: HTMLElement) {
            const prev = document.activeElement as HTMLElement | null;
            const focusables = () => [...overlay.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null || el === document.activeElement);
            const onKey = (e: KeyboardEvent) => {
                if (e.key === 'Escape') { e.preventDefault(); overlay.dispatchEvent(new CustomEvent('dialog-escape', { bubbles: true })); return; }
                if (e.key !== 'Tab') return;
                const f = focusables(); if (!f.length) return;
                const first = f[0], last = f[f.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            };
            overlay.addEventListener('keydown', onKey);
            const untrap = () => { overlay.removeEventListener('keydown', onKey); prev?.focus?.(); };
            const list = focusables();
            (overlay.querySelector<HTMLElement>('[data-autofocus]') || list[0])?.focus();
            return untrap;
        }
        
        /** Opens an overlay dialog with a focus trap; the returned function closes it and gives focus back. */
        function openDialog(overlay: HTMLElement) {
            overlay.classList.add('visible');
            const untrap = trapDialogFocus(overlay);
            const close = () => { overlay.classList.remove('visible'); overlay.removeEventListener('dialog-escape', onEsc); overlay.removeEventListener('click', onBackdrop); untrap(); };
            const onEsc = () => close();
            const onBackdrop = (e: Event) => { if (e.target === overlay) close(); };
            overlay.addEventListener('dialog-escape', onEsc);
            overlay.addEventListener('click', onBackdrop);
            return close;
        }

        function showConfirmationModal(message: string, onConfirm: () => void) {
            const overlay = document.getElementById('confirmation-modal-overlay');
            const messageEl = document.getElementById('confirmation-modal-message');
            const confirmBtn = document.getElementById('confirmation-confirm-button');
            const cancelBtn = document.getElementById('confirmation-cancel-button');

            if (!overlay || !messageEl || !confirmBtn || !cancelBtn) return;
            
            messageEl.textContent = message;
            
            const confirmHandler = () => {
                onConfirm();
                closeHandler();
            };
            
            let untrap: (() => void) | null = null;
            const closeHandler = () => {
                overlay.classList.remove('visible');
                confirmBtn.removeEventListener('click', confirmHandler);
                cancelBtn.removeEventListener('click', closeHandler);
                overlay.removeEventListener('dialog-escape', closeHandler);
                untrap?.(); untrap = null;
            };

            confirmBtn.addEventListener('click', confirmHandler);
            cancelBtn.addEventListener('click', closeHandler);
            
            overlay.addEventListener('dialog-escape', closeHandler);
            overlay.classList.add('visible');
            untrap = trapDialogFocus(overlay);
        }
        
        /**
         * Sets up the logo uploader functionality for a given modal.
         * @param prefix 'add-client' or 'edit-client'
         */
        /** Puts a logo found on the client's website into the logo box, unless a logo is already there. The person can still remove it or upload their own. */
        function applyDetectedLogo(prefix: string, dataUrl: string) {
            if (prefix !== 'add-client' || appState.modalLogoDataUrl) return;
            const dropzone = document.getElementById(`${prefix}-logo-dropzone`), preview = document.getElementById(`${prefix}-logo-preview`), img = document.getElementById(`${prefix}-logo-preview-img`) as HTMLImageElement | null;
            if (!dropzone || !preview || !img) return;
            appState.modalLogoDataUrl = dataUrl; img.src = dataUrl;
            dropzone.classList.add('hidden'); preview.classList.remove('hidden');
            showToast('Logo found on the website. Remove it to upload your own.');
        }
        function setupLogoUploader(prefix: string) {
            const input = document.getElementById(`${prefix}-logo-input`) as HTMLInputElement;
            const dropzone = document.getElementById(`${prefix}-logo-dropzone`);
            const preview = document.getElementById(`${prefix}-logo-preview`);
            const previewImg = document.getElementById(`${prefix}-logo-preview-img`) as HTMLImageElement;
            const removeBtn = document.getElementById(`${prefix}-logo-remove-btn`);

            if (!input || !dropzone || !preview || !previewImg || !removeBtn) return;

            const handleFile = (file: File) => {
                if (file && file.type.startsWith('image/')) {
                    prepareImage(file, 256).then((prepared) => {
                        appState.modalLogoDataUrl = prepared.url;
                        previewImg.src = prepared.url;
                        dropzone.classList.add('hidden');
                        preview.classList.remove('hidden');
                    }).catch(() => showToast('Could not read that image.', 'error'));
                }
            };
            
            const resetUploader = () => {
                input.value = '';
                appState.modalLogoDataUrl = null;
                previewImg.src = '';
                preview.classList.add('hidden');
                dropzone.classList.remove('hidden');
            };

            dropzone.addEventListener('click', () => input.click());
            input.addEventListener('change', () => input.files?.length && handleFile(input.files[0]));
            removeBtn.addEventListener('click', resetUploader);
            
            return resetUploader; // Return a function to reset the state when the modal closes
        }

        /** Client industries, grouped (a copy of functions/_lib/industries.js; tests/industries.test.js keeps them the same). */
        const INDUSTRY_GROUPS: [string, string[]][] = [
            ['Government and public life', ['Politics & Political Parties', 'Government & Public Sector', 'Government-Linked Companies (GLC)', 'Regulation & Policy', 'NGOs & Civil Society', 'Religious & Community Bodies']],
            ['Finance', ['Banking & Finance', 'Islamic Finance', 'Insurance & Takaful', 'Investment & Capital Markets', 'Fintech & Payments']],
            ['Energy and resources', ['Oil & Gas', 'Energy & Utilities', 'Renewable Energy', 'Mining & Commodities', 'Plantation & Agriculture']],
            ['Industry and infrastructure', ['Manufacturing & Trade', 'Semiconductors & Electronics', 'Automotive', 'Property & Construction', 'Transport & Logistics', 'Aviation', 'Maritime & Ports', 'Defence & Security']],
            ['Technology and media', ['Technology & Digital', 'Telecom & Media', 'Entertainment & Creative', 'Gaming & Esports']],
            ['Consumer', ['Retail & Consumer', 'Food & Beverage', 'Halal Industry', 'Fashion & Beauty', 'Tourism & Hospitality']],
            ['People and society', ['Healthcare', 'Pharmaceuticals & Biotech', 'Education', 'Sports', 'Public Figure & Personal Brand']],
            ['Other', ['Environment & Climate', 'Legal & Professional Services', 'Other']],
        ];
        const CLIENT_INDUSTRIES = INDUSTRY_GROUPS.flatMap(([, list]) => list);
        /** Industry choices for the client forms, in groups, plus an older free-text value if a client still has one. */
        const sectorOptionsHtml = (selected = '', placeholder = 'Choose an industry…') => {
            const opt = (x: string) => `<option value="${escapeHtml(x)}" ${x === selected ? 'selected' : ''}>${escapeHtml(x)}</option>`;
            return `<option value="">${placeholder}</option>`
                + INDUSTRY_GROUPS.map(([g, list]) => `<optgroup label="${escapeHtml(g)}">${list.map(opt).join('')}</optgroup>`).join('')
                + (selected && !CLIENT_INDUSTRIES.includes(selected) ? opt(selected) : '');
        };
        /** A logo made from the client's initials, for a client whose website gave none: a 128 px PNG data URL. */
        function initialsLogo(name: string): string | null {
            const words = name.replace(/\(.*?\)/g, ' ').replace(/^www\./i, '').split(/[\s.\-_&]+/).filter((w) => /^[\p{L}\p{N}]/u.test(w) &&!/^(sdn|bhd|berhad|the|of|and|com|my)$/i.test(w));
            const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '').slice(0, 2)).toUpperCase();
            if (!initials) return null;
            const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); if (!x) return null;
            const hues = [210, 160, 25, 280, 340, 190, 45, 120]; let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
            x.fillStyle = `hsl(${hues[h % hues.length]} 45% 32%)`; x.beginPath(); x.roundRect(0, 0, 128, 128, 28); x.fill();
            x.fillStyle = '#fff'; x.font = '600 52px "IBM Plex Sans", "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(initials, 64, 68);
            return c.toDataURL('image/png');
        }

        /**
         * Reads a client's website when its address is entered and suggests the industry (and the names the business is known by).
         * It only suggests: the person can change anything, and a choice they made themselves is never overwritten.
         */
        /** A complete address (host with a real ending, optional https:// and path), as opposed to one still being typed. */
        const looksLikeFullUrl = (v: string) => /^(https?:\/\/)?[^\s/?#:@]+\.[a-z]{2,}(\/\S*)?$/i.test(v.trim());
        /** Runs `run` by itself when a full address is pasted, or when typing has paused for a moment on one. Blur and Enter stay as they were. */
        const autoOnFullUrl = (input: HTMLInputElement | null, run: () => void) => {
            let t = 0;
            input?.addEventListener('input', () => { window.clearTimeout(t); t = window.setTimeout(() => { if (looksLikeFullUrl(input.value)) run(); }, 800); });
            input?.addEventListener('paste', () => { window.clearTimeout(t); window.setTimeout(() => { if (looksLikeFullUrl(input.value)) run(); }, 0); });
        };
        function wireSiteDetect(cfg: { website: string; status: string; industry: string; name?: string; namesBox?: string; namesList?: string; namesCheck?: string }) {
            const el = <T extends HTMLElement>(id?: string) => (id ? document.getElementById(id) : null) as T | null;
            const site = el<HTMLInputElement>(cfg.website), status = el(cfg.status), select = el<HTMLSelectElement>(cfg.industry);
            const nameInput = el<HTMLInputElement>(cfg.name), box = el(cfg.namesBox), list = el(cfg.namesList), check = el<HTMLInputElement>(cfg.namesCheck);
            let touched = false, last = '', seq = 0, names: string[] = [], autoName = '', pending: Promise<void> = Promise.resolve();
            select?.addEventListener('change', () => { touched = true; });
            /** Puts the detected organisation name in the name box, unless the person has typed their own. A name we filled in ourselves is replaced if the address changes to another company. */
            const fillName = (n?: string | null) => {
                const v = String(n || '').trim();
                if (!nameInput || !v) return;
                const cur = nameInput.value.trim();
                if (!cur || cur === autoName) { nameInput.value = v; autoName = v; }
            };

            const say = (t: string) => { if (status) status.textContent = t; };
            /** The name an address suggests: "https://www.citaglobal.my" -> "Citaglobal" (a short one-word label such as tm.com.my -> "TM"). */
            const nameFromAddress = (address: string) => {
                try {
                    const parts = new URL(address).hostname.toLowerCase().replace(/^www\d?\./, '').split('.').filter(Boolean);
                    while (parts.length > 1 && ['com', 'net', 'org', 'edu', 'gov', 'co', 'ac', 'biz', 'info', 'my', 'sg', 'id', 'uk', 'au', 'in'].includes(parts[parts.length - 1])) parts.pop();
                    const label = parts[parts.length - 1] || '';
                    return label.length <= 3 ? label.toUpperCase() : label[0].toUpperCase() + label.slice(1);
                } catch { return ''; }
            };
            // While the site is read (it can take several seconds when the site blocks readers and an archived copy is used): nothing for the
            // first 100ms, so a quick answer never flashes; then skeleton lines where the result will appear. The fields are marked busy.
            let busyTimer = 0;
            const busyEls = () => [status, select, nameInput].filter(Boolean) as HTMLElement[];
            const busyOn = () => {
                window.clearTimeout(busyTimer);
                busyEls().forEach(e => e.setAttribute('aria-busy', 'true'));
                busyTimer = window.setTimeout(() => {
                    if (status) status.innerHTML = '<span class="skeleton skeleton--line"></span><span class="skeleton skeleton--line skeleton--short"></span><span class="sr-only">Reading the website to find the organisation and suggest the industry…</span>';
                }, 100);
            };
            const busyOff = () => { window.clearTimeout(busyTimer); busyEls().forEach(e => e.removeAttribute('aria-busy')); };
            const pickSector = (sector: string, force: boolean) => {
                if (!select) return;
                if (![...select.options].some(o => o.value === sector)) select.add(new Option(sector, sector));
                if (force || !touched || !select.value) select.value = sector;
            };
            const confidence = (c: unknown) => (c ? ` (${c}% sure)` : '');
            // The way out for a site that cannot be read at all: describe the business, and the industry is suggested from that.
            let describeBox: HTMLElement | null = null;
            const showDescribe = (show: boolean) => {
                if (!status) return;
                if (!describeBox) {
                    const id = `${cfg.status}-describe`;
                    describeBox = document.createElement('div');
                    describeBox.className = 'hidden';
                    describeBox.style.marginTop = '0.75rem';
                    describeBox.innerHTML = `<label for="${id}" class="text-secondary">Or describe what the business does</label>
                        <textarea id="${id}" class="textarea textarea-bordered w-full" rows="2" maxlength="300" placeholder="e.g. A Malaysian engineering and construction group"></textarea>
                        <button type="button" class="btn btn-outline" style="margin-top:0.5rem;">Suggest industry</button>`;
                    status.insertAdjacentElement('afterend', describeBox);
                    const ta = describeBox.querySelector('textarea') as HTMLTextAreaElement, btn = describeBox.querySelector('button') as HTMLButtonElement;
                    btn.addEventListener('click', async () => {
                        const description = ta.value.trim();
                        if (description.length < 10) { say('Describe what the business does in a sentence or two.'); return; }
                        const label = btn.textContent; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Suggesting…';
                        try {
                            const res = await apiFetch('/api/client-detect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description, name: nameInput?.value || '' }) });
                            const d = await res.json().catch(() => ({}));
                            if (!res.ok || d.error || !d.sector) { say(d.error || 'We could not tell the industry from that. Choose it yourself.'); return; }
                            pickSector(d.sector, true); // they asked for this suggestion
                            say(`Suggested industry: ${d.sector}${confidence(d.confidence)}. ${d.description || ''} Please check before saving.`.replace(/\s+/g, ' '));
                            if (describeBox) describeBox.classList.add('hidden');
                        } catch { say('Could not reach the checker. Check your connection, then choose the industry yourself.'); }
                        finally { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; }
                    });
                }
                describeBox.classList.toggle('hidden', !show);
            };
            const detect = (force = false): Promise<void> => (pending = detectNow(force));
            const detectNow = async (force = false) => {
                if (!site || !select) return;
                const url = site.value.trim();
                // Any form of address: "citaglobal.my", "www.citaglobal.my/about" or a full https:// one. The server adds https:// and tidies it.
                if (!/^(https?:\/\/)?[^\s/?#:@]+\.[^\s/?#:@]+/i.test(url)) return;
                if (!force && url === last) return;
                last = url;
                const mine = ++seq;
                showDescribe(false);
                busyOn();
                try {
                    const res = await apiFetch('/api/client-detect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
                    const d = await res.json().catch(() => ({}));
                    if (mine !== seq) return; // a newer address was entered meanwhile
                    const org = d.organisation && d.organisation.name ? d.organisation : null;
                    const orgNote = org ? `Organisation: ${org.name}${org.legalName ? ` (${org.legalName})` : ''}. ` : '';
                    names = Array.isArray(d.names) ? d.names : [];
                    if (d.logo && /^data:image\//.test(d.logo)) applyDetectedLogo(cfg.website.replace(/-website-input$/, ''), d.logo); // found on the site itself, even when the industry could not be read
                    if (!res.ok || d.error) {
                        // The page or the sector could not be read, but the address alone still suggests a name. If the reply was not ours (no
                        // organisation in it), work the name out from the address here, so the form is never left blank.
                        const fallback = org ? '' : nameFromAddress(/^https?:\/\//i.test(url) ? url : 'https://' + url);
                        fillName((org && org.name) || fallback);
                        if (!names.length && fallback) names = [fallback];
                        if (box && list) { list.textContent = names.join(', '); box.classList.toggle('hidden', !names.length); }
                        const why = d.error || `Could not check the website (error ${res.status}).`;
                        say(`${orgNote || (fallback ? `Organisation: ${fallback}. ` : '')}${why} Choose the industry yourself.`);
                        showDescribe(res.status !== 400); // a mistyped address is fixed by retyping it, not by describing the business
                        return;
                    }
                    site.value = d.url; // the tidied address
                    last = d.url;
                    fillName((org && org.name) || d.siteName);
                    // When the site blocks readers, the page came from the Internet Archive's copy. Say so, with its date, so nothing is a surprise.
                    const source = d.via === 'archive' && d.archivedAt
                        ? `The site blocks automatic reading, so this comes from an archived copy dated ${new Date(d.archivedAt + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}. ` : '';
                    if (d.sector) {
                        pickSector(d.sector, false);
                        say(`${orgNote}${source}Suggested industry: ${d.sector}${confidence(d.confidence)}. ${d.description || ''} Please check both before saving.`.replace(/\s+/g, ' '));
                    } else { say(`${orgNote}${source}We could not tell the industry from the site. Choose it yourself.`); showDescribe(true); }
                    if (box && list) { list.textContent = names.join(', '); box.classList.toggle('hidden', !names.length); }
                } catch {
                    if (mine !== seq) return;
                    const fallback = nameFromAddress(/^https?:\/\//i.test(url) ? url : 'https://' + url);
                    fillName(fallback);
                    if (fallback) { names = [fallback]; if (box && list) { list.textContent = fallback; box.classList.remove('hidden'); } }
                    say(`${fallback ? `Organisation: ${fallback}. ` : ''}Could not reach the website checker. Check your connection, then choose the industry yourself.`);
                    showDescribe(true);
                } finally { if (mine === seq) busyOff(); }
            };
            site?.addEventListener('blur', () => { void detect(); });
            site?.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); void detect(); } });
            autoOnFullUrl(site, () => { void detect(); });
            return {
                detect,
                /** Resolves when the check now running (if any) has finished, so a save never goes ahead with the names still being read. */
                whenDone: () => pending,
                /** Names to start a watchlist with, when the person left the box ticked. */
                suggestedNames: () => (check && !check.checked ? [] : names),
                reset: (opts: { url?: string; message?: string } = {}) => { touched = false; seq++; last = opts.url || ''; names = []; autoName = ''; box?.classList.add('hidden'); busyOff(); showDescribe(false); say(opts.message ?? ''); },
            };
        }
        let editSiteDetect: ReturnType<typeof wireSiteDetect> | null = null;

        function showEditClientModal(client: Client) {
            const overlay = document.getElementById('edit-client-modal-overlay');
            const nameInput = document.getElementById('edit-client-name-input') as HTMLInputElement;
            const industryInput = document.getElementById('edit-client-industry-input') as HTMLSelectElement;
            const websiteInput = document.getElementById('edit-client-website-input') as HTMLInputElement;
            const stateInput = document.getElementById('edit-client-state-input') as HTMLSelectElement;
            const saveBtn = document.getElementById('edit-client-save-button');
            const cancelBtn = document.getElementById('edit-client-cancel-button');
            const closeBtn = document.getElementById('edit-client-modal-close');
            
            const dropzone = document.getElementById('edit-client-logo-dropzone');
            const preview = document.getElementById('edit-client-logo-preview');
            const previewImg = document.getElementById('edit-client-logo-preview-img') as HTMLImageElement;
            
            if (!overlay || !nameInput || !industryInput || !websiteInput || !stateInput || !saveBtn || !cancelBtn || !closeBtn || !dropzone || !preview || !previewImg) return;
            
            // Reset fields
            nameInput.value = client.name;
            industryInput.innerHTML = sectorOptionsHtml(client.industry);
            industryInput.value = client.industry || '';
            websiteInput.value = client.website || '';
            stateInput.innerHTML = stateOptionsHtml(client.homeState, 'No particular state');
            editSiteDetect?.reset({ url: client.website || '', message: client.website ? '' : 'Add the website so we can check the industry.' });
            appState.modalLogoDataUrl = client.logoUrl || null;
            loadAccessControls(client);
            
            if (client.logoUrl) {
                previewImg.src = client.logoUrl;
                preview.classList.remove('hidden');
                dropzone.classList.add('hidden');
            } else {
                preview.classList.add('hidden');
                dropzone.classList.remove('hidden');
            }
            
            const saveHandler = async () => {
                const newName = nameInput.value.trim();
                const newIndustry = industryInput.value.trim();
                const newSite = websiteInput.value.trim();
                if (!newSite) { fieldError('edit-client-website-input', 'edit-client-form-err', "Enter the client's full website address. Add it, for example www.example.com."); return; }
                if (!newName || !newIndustry) { fieldError(!newName ? 'edit-client-name-input' : 'edit-client-industry-input', 'edit-client-form-err', !newName ? 'Enter the client name. Type the name, then save again.' : "Choose the client's industry. Pick one from the list, then save again."); return; }
                (saveBtn as HTMLButtonElement).disabled = true;
                const ok = await handleEditClient(client.id, newName, newIndustry, appState.modalLogoDataUrl, newSite, stateInput.value || null, readAccessControls());
                (saveBtn as HTMLButtonElement).disabled = false;
                if (ok) closeHandler();
            };
            
            let untrap: (() => void) | null = null;
            const closeHandler = () => {
                overlay.classList.remove('visible');
                saveBtn.removeEventListener('click', saveHandler);
                cancelBtn.removeEventListener('click', closeHandler);
                closeBtn.removeEventListener('click', closeHandler);
                overlay.removeEventListener('dialog-escape', closeHandler);
                untrap?.(); untrap = null;
                appState.modalLogoDataUrl = null; // Clear temp state
            };
            
            saveBtn.addEventListener('click', saveHandler);
            cancelBtn.addEventListener('click', closeHandler);
            closeBtn.addEventListener('click', closeHandler);
            
            overlay.addEventListener('dialog-escape', closeHandler);
            overlay.classList.add('visible');
            untrap = trapDialogFocus(overlay);
        }

        // --- Client data: clients belong to the organisation and live in the database (/api/clients), so the whole team shares them ---
        const CLIENTS_STORAGE_KEY = 'prvail_clients'; // the old browser-only list. It is never written again, only read once to offer an import.
        const orgKey = (name: string) => `${name}:${authState.org?.id || ''}`;
        const getFlag = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
        const setFlag = (k: string) => { try { localStorage.setItem(k, '1'); } catch { /* not remembered */ } };

        /** A logo is shown only if it is a small inline image. Anything else renders as nothing, never as markup or a remote address. */
        const safeLogo = (u?: string | null) => (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(u || '') || /^\/api\/client-logo\?id=[A-Za-z0-9-]+&v=\d+$/.test(u || '')) ? escapeHtml(u) : '';

        /** Clients saved in this browser by earlier versions (without the old demo client). */
        function readLocalClients(): Client[] {
            try {
                const arr = JSON.parse(localStorage.getItem(CLIENTS_STORAGE_KEY) || '[]');
                return (Array.isArray(arr) ? arr : []).filter((c: any) => c && typeof c.name === 'string' && c.name.trim()
                    && !(c.id === 'prsm-01' && c.name === 'Public Relations Practitioners Society of Malaysia'))
                    .map((c: any) => ({ id: String(c.id || ''), name: String(c.name), industry: String(c.industry || ''), logoUrl: typeof c.logoUrl === 'string' ? c.logoUrl : undefined }));
            } catch { return []; }
        }
        /** Browser-saved clients whose names are not yet in the organisation. */
        const localClientsToImport = () => {
            const have = new Set(appState.clients.map(c => c.name.trim().toLowerCase()));
            return readLocalClients().filter(c => !have.has(c.name.trim().toLowerCase()));
        };

        /** Moves browser-saved clients into the organisation. Old logos can be large, so each is shrunk first. */
        async function importLocalClients(list: Client[]): Promise<{ added: number; skipped: number } | null> {
            const items = [];
            for (const c of list) {
                let logoUrl: string | undefined;
                if (c.logoUrl) {
                    try { logoUrl = (await prepareImage(new File([dataUrlToBlob(c.logoUrl)], 'logo'), 256)).url; } catch { logoUrl = undefined; }
                }
                items.push({ name: c.name, industry: c.industry, logoUrl });
            }
            const res = await apiFetch('/api/clients', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ import: items }) });
            const out = await res.json().catch(() => ({}));
            return res.ok && !out.error ? out : null;
        }

        async function fetchClients() {
            try {
                const load = async () => {
                    const res = await apiFetch('/api/clients');
                    const body = await res.json();
                    if (body.error) throw new Error(body.error);
                    appState.clients = body.clients;
                    appState.canDeleteClients = !!body.canDelete;
                };
                await load();

                // The first person to open the app after this update brings their browser's clients across automatically.
                if (!appState.clients.length && !getFlag(orgKey('prvail_clients_imported'))) {
                    const local = readLocalClients();
                    if (local.length) {
                        const r = await importLocalClients(local);
                        if (r) { setFlag(orgKey('prvail_clients_imported')); await load(); showToast(`${r.added} client${r.added === 1 ? '' : 's'} moved from this browser to your organisation.`); }
                    }
                }

                let saved: string | null = null;
                try { saved = localStorage.getItem(orgKey('prvail_current_client')); } catch { /* ignore */ }
                if (!appState.clients.some(c => c.id === appState.currentClientId)) {
                    appState.currentClientId = (saved && appState.clients.some(c => c.id === saved) ? saved : appState.clients[0]?.id) || null;
                }
                updateCurrentClient();
            } catch (error) {
                console.error("Error loading clients:", error);
                showToast("Could not load client data.", "error");
                appState.clients = [];
            }
        }

        /** Runs a clients request; shows the server's message on failure. Returns true on success. */
        async function clientRequest(url: string, method: string, body?: any, failure = 'Something went wrong.'): Promise<{ ok: boolean; data: any }> {
            try {
                const res = await apiFetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.error) { showToast(data.error || failure, 'error'); return { ok: false, data }; }
                return { ok: true, data };
            } catch { showToast(failure, 'error'); return { ok: false, data: {} }; }
        }

        /** The online profile of a client: shown on Client Coverage, with a button to run (or re-run) the research. */
        async function paintClientResearch(box: HTMLElement, clientId: string, runNow = false) {
            const draw = (r: any, note = '') => {
                const li = (a: string[]) => (a || []).map(x => '<li>' + escapeHtml(x) + '</li>').join('');
                box.innerHTML = '<div class="card" style="margin-bottom:1rem;"><div class="card-body">'
                    + '<div style="display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;align-items:center;"><h3 style="margin:0;">Online research</h3><button id="cc-research-run" type="button" class="btn btn-outline">' + (r ? 'Research again' : 'Research online') + '</button></div>'
                    + (r ? '<p class="text-secondary" style="margin:.5rem 0;">' + escapeHtml(r.kind || '') + '. AI estimate from public pages; check the links before acting.</p><p>' + escapeHtml(r.summary || '') + '</p>'
                        + (r.people && r.people.length ? '<p><strong>People:</strong> ' + escapeHtml(r.people.join(', ')) + '</p>' : '')
                        + (r.watch && r.watch.length ? '<p><strong>Worth monitoring:</strong> ' + escapeHtml(r.watch.join(', ')) + '</p>' : '')
                        + (r.risks && r.risks.length ? '<p><strong>Sensitivities:</strong></p><ul>' + li(r.risks) + '</ul>' : '')
                        + (r.sources && r.sources.length ? '<details><summary>Read ' + r.sources.length + ' online sources</summary><ul>' + r.sources.map((x: any) => '<li><a href="' + escapeHtml(x.url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(x.label) + '</a></li>').join('') + '</ul></details>' : '')
                        : '<p class="text-secondary" style="margin:.5rem 0;">' + escapeHtml(note || 'Let the AI read the website of this client, public news and an encyclopedia entry, and write up who they are and what to monitor.') + '</p>')
                    + '</div></div>';
                box.querySelector('#cc-research-run')?.addEventListener('click', () => run());
            };
            const run = async () => {
                box.innerHTML = '<div class="card" style="margin-bottom:1rem;"><div class="card-body"><h3 style="margin:0 0 .5rem;">Online research</h3><p class="text-secondary" role="status">Reading the website, public news and encyclopedia entries…</p></div></div>';
                try {
                    const res = await apiFetch('/api/client-research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId }) });
                    const d = await res.json().catch(() => ({}));
                    if (!res.ok) { draw(null, d.error || 'The research could not be completed.'); return; }
                    draw(d.research);
                } catch { draw(null, 'The research could not be completed.'); }
            };
            if (runNow) { await run(); return; }
            try { const res = await apiFetch('/api/client-research?clientId=' + encodeURIComponent(clientId)); const d = await res.json().catch(() => ({})); draw(d && d.research ? d.research : null); } catch { draw(null); }
        }

        async function handleAddClient(name: string, industry: string, logoUrl: string | null, website: string, watchlist?: any, homeState?: string | null): Promise<boolean> {
            const r = await clientRequest('/api/clients', 'POST', { name, industry, website, logoUrl, ...(homeState ? { homeState } : {}), ...(watchlist ? { watchlist } : {}) }, 'Failed to add client.');
            if (!r.ok) return false;
            await fetchClients();
            if (!appState.currentClientId) { appState.currentClientId = r.data.id; updateCurrentClient(); }
            // Whatever was added (company, person, party, NGO) with its web address is researched online in the background; the profile is on Client Coverage.
            if (website && r.data.id) apiFetch('/api/client-research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: r.data.id }) }).catch(() => {});
            showToast(watchlist ? 'Client added with a starting watchlist.' : "Client added successfully.", "success");
            renderClientsView();
            updateClientSwitcher();
            return true;
        }

        /**
         * Guided setup for a new workspace: choose a client (your own, or a sample brand to look around with), confirm what to search for,
         * then collect the latest news and show the first headlines. Uses the same calls as the Clients screen, so nothing here is special.
         */
        function openSetupWizard() {
            document.getElementById('setup-wizard')?.remove();
            const dlg = document.createElement('dialog');
            dlg.id = 'setup-wizard'; dlg.className = 'wizard'; dlg.setAttribute('aria-labelledby', 'wz-title');
            document.body.appendChild(dlg);
            const SAMPLE = { name: 'Petronas (sample)', website: 'https://www.petronas.com', industry: 'Energy & Utilities', include: ['Petronas'] };
            const st = { website: '', name: '', industry: '', names: [] as string[], sample: false };
            const stepDots = (n: number) => `<ol class="wizard__steps" aria-label="Progress">${['Client', 'Search', 'First coverage'].map((t, i) => `<li class="${i + 1 === n ? 'is-now' : i + 1 < n ? 'is-done' : ''}"${i + 1 === n ? ' aria-current="step"' : ''}>${t}</li>`).join('')}</ol>`;
            const close = () => { try { localStorage.setItem('prvail.wizard.done', '1'); } catch { /* ok */ } dlg.close(); dlg.remove(); };
            const frame = (n: number, body: string) => { dlg.innerHTML = `<div class="wizard__card">${stepDots(n)}${body}</div>`; };

            const stepStart = () => {
                frame(1, `<h2 id="wz-title">Set up your workspace</h2>
                    <p class="wizard__lead">Three quick steps: pick a client, confirm what to search for, and see the first Malaysian headlines. About two minutes.</p>
                    <div class="wizard__choices">
                        <button type="button" class="wizard__choice" id="wz-own"><strong>Add my client</strong><span>Enter the client's website. We suggest the name and industry.</span></button>
                        <button type="button" class="wizard__choice" id="wz-sample"><strong>Look around with a sample</strong><span>Uses ${SAMPLE.name}, a well-covered brand, so you see real coverage straight away. You can archive it later.</span></button>
                    </div>
                    <div class="wizard__actions"><button type="button" class="btn btn-outline" id="wz-skip">Not now</button></div>`);
                dlg.querySelector('#wz-skip')?.addEventListener('click', close);
                dlg.querySelector('#wz-own')?.addEventListener('click', () => { st.sample = false; stepClient(); });
                dlg.querySelector('#wz-sample')?.addEventListener('click', () => { st.sample = true; st.website = SAMPLE.website; st.name = SAMPLE.name; st.industry = SAMPLE.industry; st.names = [...SAMPLE.include]; stepNames(); });
            };

            const stepClient = () => {
                frame(1, `<h2 id="wz-title">Who are you monitoring?</h2>
                    <div class="wizard__field"><label for="wz-site">Client website</label><input id="wz-site" class="input" type="text" inputmode="url" autocomplete="off" placeholder="www.example.com.my" value="${escapeHtml(st.website)}"></div>
                    <div class="wizard__field"><label for="wz-name">Client name</label><input id="wz-name" class="input" type="text" maxlength="120" value="${escapeHtml(st.name)}"></div>
                    <div class="wizard__field"><label for="wz-industry">Industry</label><select id="wz-industry" class="select">${sectorOptionsHtml(st.industry)}</select></div>
                    <p id="wz-status" class="wizard__status" role="status">Enter the website and press Tab: we read it to suggest the name and industry.</p>
                    <p id="wz-error" class="error-message" role="alert"></p>
                    <div class="wizard__actions"><button type="button" class="btn btn-outline" id="wz-back">Back</button><button type="button" class="btn btn-primary" id="wz-next">Continue</button></div>`);
                const site = dlg.querySelector<HTMLInputElement>('#wz-site')!, name = dlg.querySelector<HTMLInputElement>('#wz-name')!, ind = dlg.querySelector<HTMLSelectElement>('#wz-industry')!, status = dlg.querySelector<HTMLElement>('#wz-status')!, err = dlg.querySelector<HTMLElement>('#wz-error')!;
                let last = '', pendingWz: Promise<void> = Promise.resolve();
                const detect = (): Promise<void> => (pendingWz = detectWz());
                const detectWz = async () => {
                    const url = site.value.trim();
                    if (!url || url === last) return;
                    last = url; status.textContent = 'Reading the website…';
                    try {
                        const d = await (await apiFetch('/api/client-detect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) })).json();
                        if (d.url) site.value = d.url;
                        const org = d.organisation && d.organisation.name ? d.organisation.name : d.siteName || '';
                        if (org && !name.value.trim()) name.value = org;
                        st.names = Array.isArray(d.names) ? d.names.slice(0, 5) : [];
                        if (d.sector && !ind.value) ind.value = d.sector;
                        status.textContent = d.error ? `${d.error} Fill in the name and industry yourself.` : `Suggested${d.sector ? ' industry: ' + d.sector : ''}. Please check both before you continue.`;
                    } catch { status.textContent = 'Could not read the website. Fill in the name and industry yourself.'; }
                };
                site.addEventListener('blur', () => { void detect(); });
                autoOnFullUrl(site, () => { void detect(); });
                dlg.querySelector('#wz-back')?.addEventListener('click', stepStart);
                dlg.querySelector('#wz-next')?.addEventListener('click', async () => {
                    err.textContent = '';
                    await pendingWz.catch(() => undefined); // the site may still be being read
                    if (!site.value.trim()) { err.textContent = "Enter the client's website address."; site.focus(); return; }
                    if (!name.value.trim()) { err.textContent = 'Enter the client name.'; name.focus(); return; }
                    if (!ind.value) { err.textContent = "Choose the client's industry."; ind.focus(); return; }
                    st.website = site.value.trim(); st.name = name.value.trim(); st.industry = ind.value;
                    if (!st.names.length) st.names = [st.name];
                    stepNames();
                });
                site.focus();
            };

            const stepNames = () => {
                frame(2, `<h2 id="wz-title">What should we search for?</h2>
                    <p class="wizard__lead">Headlines are matched on these names, one per line (up to 5). Add short names and well-known spellings people use.</p>
                    <div class="wizard__field"><label for="wz-terms">Names to watch</label><textarea id="wz-terms" class="textarea" rows="5">${escapeHtml([...new Set([st.sample ? SAMPLE.include[0] : st.name, ...st.names])].slice(0, 5).join('\n'))}</textarea></div>
                    <p id="wz-error" class="error-message" role="alert"></p>
                    <div class="wizard__actions"><button type="button" class="btn btn-outline" id="wz-back">Back</button><button type="button" class="btn btn-primary" id="wz-create">Create client and collect news</button></div>`);
                dlg.querySelector('#wz-back')?.addEventListener('click', () => (st.sample ? stepStart() : stepClient()));
                dlg.querySelector('#wz-create')?.addEventListener('click', async (e) => {
                    const btn = e.currentTarget as HTMLButtonElement, err = dlg.querySelector<HTMLElement>('#wz-error')!;
                    const include = (dlg.querySelector<HTMLTextAreaElement>('#wz-terms')!.value).split(/\n/).map((x) => x.trim()).filter((x) => x.length >= 2).slice(0, 5);
                    if (!include.length) { err.textContent = 'Enter at least one name to search for.'; return; }
                    btn.disabled = true; err.textContent = '';
                    const ok = await handleAddClient(st.name, st.industry, null, st.website, { include });
                    if (!ok) { btn.disabled = false; err.textContent = 'The client could not be added. Check the details, or see the message at the top of the page.'; return; }
                    st.names = include;
                    stepResult();
                });
            };

            const stepResult = async () => {
                frame(3, `<h2 id="wz-title">Collecting the latest news…</h2><div class="spinner" aria-hidden="true"></div><p class="wizard__lead" id="wz-wait">This takes up to a minute. You can close this and keep working.</p>`);
                await pullLatestNews();
                let news: any[] = [];
                try { const r = await (await apiFetch('/api/search?q=' + encodeURIComponent(st.names[0]))).json(); news = Array.isArray(r.news) ? r.news : []; } catch { /* shown as none */ }
                const items = news.slice(0, 4).map((n: any) => `<li><a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a><div class="text-secondary">${escapeHtml(n.source || '')}</div></li>`).join('');
                frame(3, `<h2 id="wz-title">${news.length ? `Found ${news.length}${news.length >= 60 ? '+' : ''} headline${news.length === 1 ? '' : 's'} naming ${escapeHtml(st.names[0])}` : 'Your workspace is ready'}</h2>
                    ${news.length ? `<p class="wizard__lead">${verifiedBadge()} Each one links to the original article. The newest:</p><ul class="wizard__news">${items}</ul>` : '<p class="wizard__lead">No stored headline names this client yet. Use Client Coverage to load history (all time), or check back after the next automatic collection.</p>'}
                    <p class="wizard__next">Next: set a measurable objective so the briefing can say whether you are on track.</p>
                    <div class="wizard__actions"><button type="button" class="btn btn-outline" id="wz-cov">Open Client Coverage</button><button type="button" class="btn btn-primary" id="wz-obj">Set an objective</button></div>`);
                dlg.querySelector('#wz-cov')?.addEventListener('click', () => { close(); switchView('client-coverage-view'); });
                dlg.querySelector('#wz-obj')?.addEventListener('click', () => { close(); switchView('measure-objectives-view'); });
            };

            dlg.addEventListener('cancel', () => { try { localStorage.setItem('prvail.wizard.done', '1'); } catch { /* ok */ } });
            stepStart();
            dlg.showModal();
        }

        async function handleEditClient(id: string, name: string, industry: string, logoUrl: string | null, website: string, homeState: string | null, access?: { restricted: boolean; accessUserIds: string[] }): Promise<boolean> {
            const expectedUpdatedAt = appState.clients.find(c => c.id === id)?.updatedAt;
            const r = await clientRequest(`/api/clients?id=${encodeURIComponent(id)}`, 'PATCH', { name, industry, logoUrl, website, homeState, expectedUpdatedAt, ...(access || {}) }, 'Failed to update client.');
            if (!r.ok) { if (r.data?.code === 'conflict') { await fetchClients(); renderClientsView(); } return false; }
            await fetchClients();
            showToast("Client updated successfully.", "success");
            renderClientsView();
            updateClientSwitcher();
            return true;
        }

        async function handleDeleteClient(id: string) {
            const wasCurrentClient = appState.currentClientId === id;
            const r = await clientRequest(`/api/clients?id=${encodeURIComponent(id)}`, 'DELETE', undefined, 'Failed to archive client.');
            if (!r.ok) return;
            if (wasCurrentClient) appState.currentClientId = null;
            await fetchClients();
            if (wasCurrentClient) switchView(getActiveView()); // refresh with the next client, or the empty state
            showToast("Client archived. Restore it any time in the next 30 days under Archived clients.", "success");
            renderClientsView();
            updateClientSwitcher();
        }

        function updateCurrentClient() {
            appState.currentClient = appState.clients.find(c => c.id === appState.currentClientId) || null;
            if (appState.currentClientId) { try { localStorage.setItem(orgKey('prvail_current_client'), appState.currentClientId); } catch { /* not remembered */ } }
        }

        // --- NEW MODULES ---

        /** Renders Monitor: Video Intelligence View */
        /** Renders Monitor: Video Generation View */
        /** Renders Verify: Deepfake Detection View */
        function renderVeritasDeepfakeView() {
            const container = document.getElementById('veritas-deepfake-view');
            if (!container) return;
            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Deepfake Detection <span class="badge badge-ghost">Experimental</span></h2>
                        <p class="text-secondary">Reads an image's own provenance data (Content Credentials, metadata) and adds an opinion from a general AI model.</p>
                        <div class="compliance-card compliance-card--high-risk" role="note" style="margin-top:0.75rem;">
                            <div class="compliance-card-body pb-0"><span class="compliance-card__title">This tool cannot tell you that an image is real</span></div>
                            <p>It is not a forensic detector. Realistic AI images, and edits of real photos, often pass it, and real photos are sometimes flagged. Only a valid signed Content Credential or an AI marker in the file is firm evidence. Otherwise the answer is "cannot tell": find the original source before you rely on, or publish, any image.</p>
                        </div>
                    </div>
                     <button id="export-deepfake-pdf-button" class="btn btn-outline" style="display: none;">Export as PDF</button>
                </div>
                <div class="veritas-grid" id="deepfake-export-content">
                    <div class="input-panel">
                         <div class="card">
                            <div class="card-body pb-0"><h3>Image Authenticity Check</h3></div>
                            <div class="card-body">
                                <div id="deepfake-upload-dropzone" class="image-dropzone">
                                    <input type="file" id="deepfake-upload-input" accept="image/*" style="display: none;">
                                    <div class="image-dropzone-prompt"><p>Drop image here or click to upload</p><p class="text-secondary">This check reads images only. For a video, use <button type="button" class="link-button" id="deepfake-to-video">Video Analysis</button>.</p></div>
                                </div>
                                <div id="deepfake-preview-container" class="image-preview hidden">
                                    <img id="deepfake-preview-element" src="#" alt="Image preview" />
                                </div>
                                <button id="analyze-deepfake-button" class="btn btn-primary" disabled>Check Authenticity</button>
                            </div>
                        </div>
                    </div>
                    <div class="output-panel">
                        <div id="deepfake-results-container">
                            <div class="empty-state">
                                <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0Z"/></svg>
                                <h4>Awaiting Image</h4>
                                <p>Upload an image to assess its authenticity.</p>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            
            // Re-use image upload logic, but scoped to this view
            const dropzone = document.getElementById('deepfake-upload-dropzone');
            const fileInput = document.getElementById('deepfake-upload-input') as HTMLInputElement;
            const previewContainer = document.getElementById('deepfake-preview-container');
            const previewElement = document.getElementById('deepfake-preview-element') as HTMLImageElement;
            const analyzeButton = document.getElementById('analyze-deepfake-button') as HTMLButtonElement;

            const handleFile = (file: File) => {
                 if (file && isVideoFile(file)) {
                    // A video is not an image to check here. Say so, and take the user to the screen that reads video.
                    const bins = document.getElementById('deepfake-results-container');
                    if (bins) bins.innerHTML = `<div class="empty-state" role="alert"><h4>This check reads images only</h4><p>Videos are read in Video Analysis: the sound is transcribed, client mentions are found, and still frames are checked for clients shown on screen.</p><p><button type="button" class="btn btn-primary" id="deepfake-go-video">Open Video Analysis</button></p></div>`;
                    document.getElementById('deepfake-go-video')?.addEventListener('click', () => document.querySelector<HTMLElement>('.sub-nav-item[data-view="signal-video-view"]')?.click());
                    showToast('That is a video. Open Video Analysis to read it.', 'error');
                    return;
                 }
                 if (file && file.type.startsWith('image/')) {
                    // Keep the ORIGINAL file for the check: shrinking or re-encoding would erase the traces detectors read.
                    if (file.size > 10 * 1024 * 1024) { showToast('That image is over 10 MB. Use the original file under 10 MB.', 'error'); return; }
                    appState.deepfakeFile = file;
                    previewElement.src = URL.createObjectURL(file);
                    dropzone?.classList.add('hidden');
                    previewContainer?.classList.remove('hidden');
                    analyzeButton.disabled = false;
                    void handleDeepfakeDetection(); // straight to the check: nothing to write or fill in
                }
            };
            dropzone?.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('#deepfake-to-video')) return; fileInput.click(); });
            document.getElementById('deepfake-to-video')?.addEventListener('click', (e) => { e.stopPropagation(); document.querySelector<HTMLElement>('.sub-nav-item[data-view="signal-video-view"]')?.click(); });
            dropzone?.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
            dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
            dropzone?.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); if (e.dataTransfer?.files.length) handleFile(e.dataTransfer.files[0]); });
            fileInput.addEventListener('change', () => fileInput.files?.length && handleFile(fileInput.files[0]));

            analyzeButton?.addEventListener('click', handleDeepfakeDetection);
            // The report names the exact file that was checked: its name, size and SHA-256, worked out in the browser.
            const fileScope = async () => {
                const f = appState.deepfakeFile;
                if (!f) return '';
                const h = await fileSha256(f);
                return h ? `${f.name} (${Math.round(f.size / 1024)} KB), SHA-256 ${h.slice(0, 16)}...${h.slice(-8)}` : f.name;
            };
            document.getElementById('export-deepfake-pdf-button')?.addEventListener('click', async () => handleGenericPdfExport(
                'deepfake-export-content',
                'export-deepfake-pdf-button',
                'Image Authenticity Report',
                { subtitle: 'AI-generation review and file provenance', scope: await fileScope(), notes: ['Findings are limited to what the reviewers can locate. Absence of findings is not proof that an image is authentic.', 'Content Credentials (C2PA), where present and valid, are stronger evidence of provenance than any visual review.', 'When the reviewers disagree, or only one responds, treat the result as inconclusive.'] }
            ));
        }

        // --- Image Authenticity Check: the multi-model forensic result ---
        // The server (functions/_lib/forensic.js) maps every finding to one of these seven areas, so the screen can group them.
        const FORENSIC_AREAS: [string, string][] = [['hands', 'Hands and fingers'], ['faces', 'Faces and eyes'], ['background', 'Background'], ['text', 'Text and logos'], ['lighting', 'Lighting and shadows'], ['geometry', 'Objects and geometry'], ['texture', 'Textures'], ['other', 'Other']];
        /** Reviewers are labelled A, B, C in the order they answered, never by product: the screen does not say which AI did what. */
        const reviewerLabeller = (fx: any) => {
            const ids: string[] = [...Object.keys(fx.perModel || {}), ...((fx.failed || []).map((x: any) => x.model))];
            const seen = [...new Set(ids)];
            return (id: string) => `Reviewer ${String.fromCharCode(65 + Math.max(0, seen.indexOf(id)))}`;
        };
        /** Conservative colours: red only for a strong verdict, amber for a likely one, grey for undecided, a quiet green for "likely authentic". */
        const forensicTone = (verdict: string) => ({ 'AI-generated': 'danger', 'Likely AI-generated': 'warn', 'Inconclusive': 'grey', 'Likely authentic': 'ok' } as { [k: string]: string })[verdict] || 'grey';

        /** The headline for the Result card, from the forensic verdict. Never says "fake" and never says "verified real". */
        function forensicBanner(fx: any, pv: any): { tone: string; title: string; text: string } {
            const conf = `${fx.confidence} confidence`;
            if (fx.verdict === 'AI-generated') return { tone: 'high', title: `AI-generated: strong, located signs (${conf})`, text: 'Both reviews point the same way. This is an opinion from AI models, so verify the source before relying on the image.' };
            if (fx.verdict === 'Likely AI-generated') return { tone: 'medium', title: `Likely AI-generated (${conf})`, text: 'The review located signs of AI generation, but not enough to be sure. Check the source.' };
            if (fx.verdict === 'Likely authentic') {
                const hasData = !!(pv.camera || pv.c2pa);
                return { tone: 'neutral', title: `No AI-generation artifacts located (${conf})`, text: hasData
                    ? 'The file has camera or credential data, but metadata can be copied or forged and modern AI images often look real. Not finding signs is not proof the image is authentic.'
                    : 'This file has no camera or Content Credentials data (common for screenshots and re-shared images), so it cannot be called authentic. Not finding signs is not proof.' };
            }
            return { tone: 'neutral', title: `Inconclusive (${conf})`, text: fx.disagreement ? 'The models gave different answers. Check the source before relying on the image.' : 'Some signs may be present but not strong enough to call. Check the source.' };
        }

        /** The review card: overall verdict, one chip per model, the located findings grouped by area, the top evidence, and which models were used. */
        function forensicViewHtml(fx: any): string {
            const reviewer = reviewerLabeller(fx);
            const chip = (cls: string, text: string, title = '') => `<span class="fx-chip fx-chip--${cls}"${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(text)}</span>`;
            const perModel = Object.entries(fx.perModel || {}) as [string, any][];
            const failed: { model: string; error: string; code?: string }[] = fx.failed || [];
            const chips = [
                ...perModel.map(([m, pm]) => chip(forensicTone(pm.verdict), `${reviewer(m)} · ${pm.verdict}`, `${pm.confidence}% confident`)),
                ...failed.map((x) => chip('muted', `${reviewer(x.model)} · unavailable`, `This reviewer did not answer${x.code ? ` (reason ${x.code})` : ''}.`)),
            ].join('');

            // The three states: agreement, disagreement, and one model missing.
            const notes: string[] = [];
            if (fx.disagreement) {
                const said = Object.values(fx.verdicts || {}).map((v: any) => String(v).toLowerCase());
                const ai = said.filter((v) => /ai-generated|ai generated/.test(v)).length, real = said.filter((v) => /authentic/.test(v)).length;
                const split = said.length >= 3 && ai !== real ? ` ${Math.max(ai, real)} of ${said.length} lean ${ai > real ? 'AI-generated' : 'authentic'}.` : '';
                notes.push('The reviewers disagreed, so treat this as inconclusive.' + split + ' Each reviewer’s findings are below so you can judge.');
            }
            if (failed.length) notes.push((fx.models || []).length === 1 ? 'Only one model responded; confidence reduced.' : `${(fx.models || []).length} of ${(fx.models || []).length + failed.length} reviewers responded; confidence reduced.`);

            const findings: any[] = fx.findings || [];
            const byArea = new Map<string, any[]>();
            findings.forEach((f) => { const k = FORENSIC_AREAS.some(([key]) => key === f.category) ? f.category : 'other'; byArea.set(k, [...(byArea.get(k) || []), f]); });
            const twoModels = perModel.length > 1;
            const areaHtml = FORENSIC_AREAS.filter(([k]) => byArea.has(k)).map(([k, label]) => `
                <div class="fx-area"><h5>${label}</h5><ul class="fx-list">${byArea.get(k)!.map((f) => `
                    <li><span class="fx-strength fx-strength--${escapeHtml(f.strength)}">${escapeHtml(f.strength)}</span> ${escapeHtml(f.observation)}
                        ${f.region ? `<div class="text-secondary">Where: ${escapeHtml(f.region)}${twoModels ? `, seen by ${escapeHtml(reviewer(f.model))}` : ''}</div>` : ''}</li>`).join('')}</ul></div>`).join('');
            const clean = FORENSIC_AREAS.filter(([k]) => k !== 'other' && !byArea.has(k)).map(([, label]) => label);
            const findingsHtml = findings.length
                ? `<details class="fx-findings" open><summary>Findings (${findings.length})</summary>${areaHtml}${clean.length ? `<p class="text-secondary fx-clean">No findings in: ${clean.map((c) => escapeHtml(c.toLowerCase())).join(', ')}.</p>` : ''}</details>`
                : `<p><strong>No AI-generation artifacts located.</strong> <span class="text-secondary">Checked: ${FORENSIC_AREAS.filter(([k]) => k !== 'other').map(([, l]) => escapeHtml(l.toLowerCase())).join(', ')}.</span></p>`;

            const evidence = String(fx.evidence || '').split('\n').map((e) => e.trim()).filter((e) => e && e !== 'No structured findings returned.');
            const reviewers = (fx.models || []).length;
            return `
                <div class="fx-verdict"><span class="fx-badge fx-badge--${forensicTone(fx.verdict)}">${escapeHtml(fx.verdict)}</span> <span class="text-secondary">${escapeHtml(fx.confidence)} confidence</span></div>
                <div class="fx-chips" aria-label="What each model concluded">${chips}</div>
                ${notes.map((n) => `<p class="fx-note" role="note">${escapeHtml(n)}</p>`).join('')}
                ${evidence.length ? `<h5 class="text-secondary" style="margin:1rem 0 0.4rem;">Top evidence</h5><ul class="dash-list">${evidence.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : ''}
                <div style="margin-top:1rem;">${findingsHtml}</div>
                <p class="text-secondary" role="note" style="margin-top:1rem;">An AI opinion, not proof. It reports only located artifacts: a clean result doesn’t mean the image is real. Check Content Credentials for stronger provenance evidence.</p>
                <p class="text-secondary fx-models">Reviewed independently by ${reviewers} AI model${reviewers === 1 ? '' : 's'}.${(fx.rechecked || []).length ? ' A second look was taken where the first found nothing.' : ''}</p>`;
        }

        /** SHA-256 of a file as lower-case hex, worked out in the browser. Empty when the browser cannot do it. */
        async function fileSha256(f: File): Promise<string> {
            try { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join(''); } catch { return ''; }
        }

        /** The strip every AI-written result opens with: the client, the time (MYT) and an honest line that a person must review it. */
        function aiDraftHeader(what: string): string {
            const client = appState.currentClient?.name || '';
            return `<div class="vf-meta">${client ? `<span class="client-chip" title="The client this is filed under">Client: ${escapeHtml(client)}</span>` : ''}<span class="vf-meta__item">${escapeHtml(formatStamp(new Date()))}</span></div>
                <p class="vf-guard" role="note">${estimateBadge('AI draft')} ${escapeHtml(what)} is written by AI. A person should review it before it is used or sent.</p>`;
        }

        /** Opens another screen from the sidebar, then fills its form once it is on screen. Nothing is submitted for the person. */
        function goToAndFill(viewId: string, fill: () => boolean) {
            document.querySelector<HTMLElement>(`.sub-nav-item[data-view="${viewId}"]`)?.click();
            let tries = 0;
            const t = window.setInterval(() => { if (fill() || ++tries > 20) window.clearInterval(t); }, 100);
        }

        async function handleDeepfakeDetection() {
            const button = document.getElementById('analyze-deepfake-button') as HTMLButtonElement;
            const resultsContainer = document.getElementById('deepfake-results-container');
            const exportBtn = document.getElementById('export-deepfake-pdf-button');
            const file = appState.deepfakeFile;

            if (!file || !resultsContainer) return;

            button.disabled = true;
            button.innerHTML = '<div class="spinner"></div> Checking...';
            if (exportBtn) exportBtn.style.display = 'none';
            resultsContainer.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Reviewing the image and reading its metadata…</p></div>`;

            try {
                const fd = new FormData();
                fd.append('file', file); // original: its metadata is read as-is
                try {
                    // A smaller copy for the vision model, which is slow and size-limited on full photos.
                    const prepared = await prepareImage(file);
                    fd.append('review', dataUrlToBlob(prepared.url), 'review.jpg');
                } catch { /* the check still runs on metadata alone */ }
                const res = await apiFetch('/api/detect', { method: 'POST', body: fd });
                const r = await readApiJson(res);
                if (r.error) throw new Error(r.error);

                const cred = await verifyCredentials(file); // signature check of Content Credentials, in this browser
                const VERDICTS: { [k: string]: { tone: string; title: string; text: string } } = {
                    likely_ai: { tone: 'high', title: 'The AI review sees strong signs of AI generation or manipulation', text: 'Verify the source before relying on this image.' },
                    declared_ai: { tone: 'high', title: 'The file says AI was involved', text: 'Metadata in the file declares generative AI involvement.' },
                    inconclusive: { tone: 'neutral', title: 'Inconclusive', text: 'Some signs are present but not strong enough to call. Check the source.' },
                    unverified: { tone: 'neutral', title: 'Nothing conclusive', text: 'The AI review saw no clear signs, but this file has no camera or Content Credentials data (common for screenshots and re-shared images), so it cannot be called authentic. Check the source.' },
                    no_strong_signals: { tone: 'neutral', title: 'No signs found, which does not make it authentic', text: 'The AI review saw nothing odd and the file has camera or credential data, but metadata can be copied or forged and modern AI images often look real. Check the source.' },
                    not_checked: { tone: 'neutral', title: 'The image could not be reviewed', text: r.reviewError || '' },
                };
                let v = VERDICTS[r.verdict] || VERDICTS.not_checked;
                const fx = r.review?.forensic;
                if (fx && r.verdict !== 'declared_ai') v = forensicBanner(fx, r.provenance || {});
                if (cred.status === 'valid' && cred.aiGenerated) {
                    v = { tone: 'high', title: 'A signed Content Credential says this image was AI-generated', text: `Signed by ${cred.issuer || 'an unnamed signer'}${cred.generator ? ' using ' + cred.generator : ''}. The signature is intact and the file has not been changed since.` };
                } else if (cred.status === 'invalid') {
                    v = { tone: 'high', title: 'This image carries a Content Credential that no longer checks out', text: 'The file was altered after it was signed, or the signature is damaged. Treat the image as modified and check the source.' };
                }
                const credRow = cred.status === 'error' ? 'could not be checked in this browser' : cred.status === 'none' ? 'none found' : cred.status === 'valid' ? `signature intact${cred.issuer ? ', signed by ' + cred.issuer : ''}${cred.aiGenerated ? ', declares AI generation' : ''}` : 'present but does not verify' + (cred.problems.length ? ' (' + cred.problems.join(', ') + ')' : '');
                const pv = r.provenance || {};
                const signal = (label: string, found: boolean | string | null, note: string) =>
                    `<li><strong>${label}:</strong> ${found ? 'found' : 'not found'}${typeof found === 'string' && found ? ' (' + escapeHtml(found) + ')' : ''}<div class="text-secondary">${note}</div></li>`;
                const forensicCard = fx ? forensicViewHtml(fx) : `<p class="text-secondary">${escapeHtml(r.reviewError || 'The visual review did not run.')}</p>`;
                const couldNotReview = !fx && r.verdict === 'not_checked';

                const sha = await fileSha256(file);
                const stamp = formatStamp(new Date());
                const clientName = appState.currentClient?.name || '';
                const firstCheck = (() => { try { return localStorage.getItem('verifySeen') !== '1'; } catch { return true; } })();
                try { localStorage.setItem('verifySeen', '1'); } catch { /* ok */ }
                resultsContainer.innerHTML = `
                    <div class="card vf-result">
                        <div class="card-body">
                            <div class="vf-meta">
                                ${clientName ? `<span class="client-chip" title="The client this check is filed under">Client: ${escapeHtml(clientName)}</span>` : ''}
                                <span class="vf-meta__item">${escapeHtml(stamp)}</span>
                                ${sha ? `<span class="vf-meta__item" title="SHA-256 of the file you checked: ${sha}">SHA-256 <span class="ep-hash">${sha.slice(0, 12)}…${sha.slice(-6)}</span></span>` : ''}
                            </div>
                            <div class="vf-verdict compliance-card compliance-card--${v.tone}">
                                <div class="compliance-card-body pb-0"><span class="compliance-card__title">${escapeHtml(v.title)}</span></div>
                                ${v.text ? `<p>${escapeHtml(v.text)}</p>` : ''}
                            </div>
                            <p class="vf-guard" role="note">${unverifiedBadge('Cannot prove authenticity')} Trace the image back to its original source before you act on it.</p>
                            ${r.reviewError && r.verdict !== 'not_checked' ? `<p class="error-message" role="alert">${escapeHtml(r.reviewError)}</p>` : ''}
                            <div class="vf-grid">
                                <section class="vf-col" aria-label="AI visual review">
                                    <h4>AI visual review ${estimateBadge()}</h4>
                                    ${forensicCard}
                                    ${couldNotReview ? '<button type="button" class="btn btn-outline" id="deepfake-retry">Try the review again</button>' : ''}
                                </section>
                                <section class="vf-col" aria-label="File provenance">
                                    <h4>File provenance</h4>
                                    <ul class="dash-list">
                                        <li><strong>Content Credentials signature check:</strong> <span class="ep-badge ep-badge--verified" title="This step runs in your browser; the image is not uploaded for it.">Checked in your browser</span> ${escapeHtml(credRow)}<div class="text-secondary">Done in your browser; the image is not uploaded for this step. A valid signature shows who signed the file and that it is unchanged, not that the picture is true or the signer trusted. No credential proves nothing: screenshots and re-shares strip it.</div></li>
                                ${signal('Content Credentials (C2PA) marker', pv.c2pa, 'A provenance record some cameras and AI tools embed. Found here means present, not verified. Its absence proves nothing, since it is easily stripped.')}
                                ${signal('AI-generated marker', pv.aiDeclared, 'An IPTC "algorithmic media" tag that declares generative AI.')}
                                ${signal('Generator named in metadata', pv.generator || false, 'A known image generator written into the file.')}
                                ${signal('Camera metadata (EXIF)', pv.camera || pv.exif, 'Real photos usually carry it. Social platforms and screenshots strip it, so its absence means little.')}
                                    </ul>
                                </section>
                            </div>
                            <div class="vf-actions" data-no-pdf>
                                <button type="button" class="btn btn-outline" id="vf-to-claim">Log in Claim Check</button>
                                <button type="button" class="btn btn-outline" id="vf-to-holding">Draft holding statement in Protect</button>
                            </div>
                            <details class="how-to-read text-secondary"${firstCheck ? ' open' : ''}><summary><strong>How to read this check</strong></summary><p role="note">This panel runs the image through AI vision models that look for specific signs of generation or manipulation (hands and fingers, faces, background figures, text, lighting, geometry and texture) and reports only what they can actually locate. It is an opinion, not a measurement: a clean result does <strong>not</strong> prove the image is authentic, and a flagged result is a prompt to look closer, not a verdict. Where available, the Content Credentials (C2PA) check under File provenance is stronger evidence of provenance than any visual review. When the models disagree, or only one responds, treat the result as inconclusive.</p></details>
                            <p class="text-secondary" style="margin-top:0.75rem;">${escapeHtml(r.limitations || '')}</p>
                        </div>
                    </div>
                `;
                const imageName = file.name || 'the image';
                document.getElementById('vf-to-claim')?.addEventListener('click', () => goToAndFill('veritas-claim-view', () => {
                    const box = document.querySelector<HTMLTextAreaElement>('.claim-input'); if (!box) return false;
                    box.value = `The image "${imageName}" is authentic and unaltered.`; box.dispatchEvent(new Event('input', { bubbles: true })); box.focus(); return true;
                }));
                document.getElementById('vf-to-holding')?.addEventListener('click', () => goToAndFill('aegis-scenario-view', () => {
                    const t = document.getElementById('scenario-title-input') as HTMLInputElement | null, d = document.getElementById('scenario-details-input') as HTMLTextAreaElement | null; if (!t || !d) return false;
                    t.value = 'Questions about the authenticity of an image';
                    d.value = `An image${clientName ? ' linked to ' + clientName : ''} is being questioned. Verify result: ${v.title}. The original source is not yet confirmed. Prepare a holding statement and the next steps.`; d.focus(); return true;
                }));
                if (exportBtn) exportBtn.style.display = 'inline-flex';
                document.getElementById('deepfake-retry')?.addEventListener('click', () => handleDeepfakeDetection());
            } catch (e: any) {
                resultsContainer.innerHTML = `<div class="empty-state" role="alert"><p class="error-message">Could not complete the review: ${escapeHtml(e?.message || 'the service is unavailable')}</p><button type="button" class="btn btn-outline" id="deepfake-retry">Try again</button></div>`;
                document.getElementById('deepfake-retry')?.addEventListener('click', () => handleDeepfakeDetection());
            } finally {
                button.disabled = false;
                button.innerHTML = 'Check Authenticity';
            }
        }
        
        /** Renders Protect: Scenario Planner View */
        function renderAegisScenarioView() {
            const container = document.getElementById('aegis-scenario-view');
            if (!container) return;
             container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Scenario Planner</h2>
                        <p class="text-secondary">Generate detailed, multi-stage crisis response plans.</p>
                    </div>
                    <button id="export-scenario-pdf-button" class="btn btn-outline" style="display: none;">Export as PDF</button>
                </div>
                 <div class="scenario-grid">
                     <div class="card">
                         <div class="card-body pb-0"><h3>Define Crisis Scenario</h3></div>
                         <div class="card-body">
                            <div class="form-control">
                                <label for="scenario-title-input">Scenario Title</label>
                                <input type="text" id="scenario-title-input" class="input input-bordered w-full" placeholder="e.g., Product Contamination Allegation">
                            </div>
                            <div class="form-control">
                                <label for="scenario-details-input">Scenario Details</label>
                                <textarea id="scenario-details-input" class="textarea textarea-bordered w-full" placeholder="Describe the crisis in detail..."></textarea>
                            </div>
                            <button id="generate-plan-button" class="btn btn-primary">Generate Response Plan</button>
                        </div>
                    </div>
                    <div id="scenario-plan-output">
                        <div class="empty-state">
                             <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                            <h4>Define a Scenario</h4>
                            <p>Fill out the details of a potential crisis to generate a strategic response plan.</p>
                        </div>
                    </div>
                </div>
            `;
            document.getElementById('generate-plan-button')?.addEventListener('click', handleScenarioPlanGeneration);
            document.getElementById('export-scenario-pdf-button')?.addEventListener('click', () => handleGenericPdfExport(
                'scenario-plan-output',
                'export-scenario-pdf-button',
                'Scenario Plan Report',
                { subtitle: 'Response planning', notes: ['Scenarios and recommended actions are AI-assisted suggestions for a person to review. They are not facts, forecasts or advice.'] }
            ));
            // Arriving from a headline's "Plan a response": seed the scenario from that coverage.
            if (scenarioPrefill) {
                const titleEl = document.getElementById('scenario-title-input') as HTMLInputElement | null;
                const detailsEl = document.getElementById('scenario-details-input') as HTMLTextAreaElement | null;
                if (titleEl) titleEl.value = scenarioPrefill.slice(0, 120);
                if (detailsEl) detailsEl.value = `Potential reputational risk raised by this coverage:\n\n"${scenarioPrefill.slice(0, 300)}"\n\nDescribe the exposure, who is affected, and what has been said publicly so far.`;
                (detailsEl || titleEl)?.scrollIntoView({ block: 'center' });
                titleEl?.focus();
                scenarioPrefill = null;
            }
        }
        
        async function handleScenarioPlanGeneration() {
            const title = (document.getElementById('scenario-title-input') as HTMLInputElement).value;
            const details = (document.getElementById('scenario-details-input') as HTMLTextAreaElement).value;
            const outputContainer = document.getElementById('scenario-plan-output');
            const button = document.getElementById('generate-plan-button') as HTMLButtonElement;
            const exportBtn = document.getElementById('export-scenario-pdf-button');
            if (!title || !details || !outputContainer || !button) return;

            button.disabled = true;
            button.innerHTML = '<div class="spinner"></div> Generating...';
            if (exportBtn) exportBtn.style.display = 'none';
            outputContainer.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>AI is formulating a strategic response...</p></div>`;

            try {
                const prompt = `
                    You are a crisis communications expert. Create a strategic response plan for the following scenario:
                    Title: "${title}"
                    Details: "${details}"

                    Structure the plan into three phases.
                    Return a single valid JSON object with three keys:
                    1. "immediate": An array of 3-4 strings detailing actions for the first 24 hours.
                    2. "shortTerm": An array of 3-4 strings for actions during the first week.
                    3. "longTerm": An array of 3-4 strings for recovery and reputation rebuilding actions.
                `;
                const result = await generateJson(prompt);
                
                outputContainer.innerHTML = `
                    <div class="card" id="scenario-plan-export-content">
                        <div class="card-body pb-0"><h3>Response Plan: ${escapeHtml(title)}</h3></div>
                        <div class="card-body">
                            ${aiDraftHeader('This response plan')}
                            <div class="plan-stage-card">
                                <h4>Immediate Actions (First 24 Hours)</h4>
                                <ul>${result.immediate.map((s: string) => `<li>${escapeHtml(String(s))}</li>`).join('')}</ul>
                            </div>
                            <div class="plan-stage-card">
                                <h4>Short-Term Strategy (Week 1)</h4>
                                <ul>${result.shortTerm.map((s: string) => `<li>${escapeHtml(String(s))}</li>`).join('')}</ul>
                            </div>
                            <div class="plan-stage-card">
                                <h4>Long-Term Recovery</h4>
                                <ul>${result.longTerm.map((s: string) => `<li>${escapeHtml(String(s))}</li>`).join('')}</ul>
                            </div>
                        </div>
                    </div>
                `;
                if (exportBtn) exportBtn.style.display = 'inline-flex';
            } catch(e) {
                 outputContainer.innerHTML = `<div class="empty-state">${aiFailure('generate the plan', e)}</div>`;
            } finally {
                button.disabled = false;
                button.innerHTML = 'Generate Response Plan';
            }
        }

        /** Renders Engage: Prep Lab (interview preparation and message testing, both written by Cloudflare Workers AI and labelled as estimates). */
        /** Engage > Newsroom: the organisation's public page of releases. Members write and submit; an owner approves and publishes. */
        async function renderNewsroomView() {
            const container = document.getElementById('engage-newsroom-view');
            if (!container) return;
            container.innerHTML = `<div class="view-header"><div><h2>Newsroom</h2><p class="text-secondary">Your public page of news releases. Write a release, send it for approval, and an owner publishes it. Nothing is public until it is published.</p></div></div><div id="nr-body">${loadingHtml('Loading the newsroom…')}</div>`;
            const body = container.querySelector<HTMLElement>('#nr-body')!;
            let d: any;
            try { d = await readApiJson(await apiFetch('/api/newsroom')); if (d.error) throw new Error(d.error); } catch (e: any) { body.innerHTML = errorHtml(e.message); return; }
            const owner = !!d.canPublish, room = d.newsroom;
            container.dataset.nrSetup = room ? '' : '1';
            const url = room ? `${location.origin}/n/${room.slug}` : '';
            const when = (t: number | null) => (t ? new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
            const badge = (st: string) => st === 'published' ? '<span class="ep-badge ep-badge--verified">Published</span>' : st === 'pending' ? '<span class="ep-badge ep-badge--estimate">Awaiting approval</span>' : '<span class="ep-badge ep-badge--unverified">Draft</span>';
            const pick = container.dataset.nrClient || '';
            const shown = (d.posts || []).filter((x: any) => !pick || (pick === '-' ? !x.clientId : x.clientId === pick));
            const clientOptions = (sel: string | null, all: string) => `<option value="">${all}</option>` + appState.clients.map((c: any) => `<option value="${escapeHtml(c.id)}"${c.id === sel ? ' selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
            const rows = shown.map((x: any) => `<tr>
                <td><strong>${escapeHtml(x.title)}</strong>${x.status === 'published' && room ? `<div><a href="${escapeHtml(url)}/${escapeHtml(x.slug)}" target="_blank" rel="noopener">View public page</a></div>` : ''}<div class="text-secondary">${x.clientName ? 'Client: ' + escapeHtml(x.clientName) + ' · ' : ''}${escapeHtml(x.authorName || '')}</div></td>
                <td>${badge(x.status)}</td><td>${when(x.publishedAt || x.updatedAt)}</td>
                <td class="nr-actions">
                    <button class="btn btn-outline" data-nr-edit="${escapeHtml(x.id)}">Edit</button>
                    ${x.status === 'draft' ? `<button class="btn btn-outline" data-nr-act="submit" data-id="${escapeHtml(x.id)}">Send for approval</button>` : ''}
                    ${owner && room && x.status !== 'published' ? `<button class="btn btn-primary" data-nr-act="publish" data-id="${escapeHtml(x.id)}">Approve and publish</button>` : ''}
                    ${owner && x.status === 'pending' ? `<button class="btn btn-outline" data-nr-act="reject" data-id="${escapeHtml(x.id)}">Return to draft</button>` : ''}
                    ${owner && x.status === 'published' ? `<button class="btn btn-outline" data-nr-act="unpublish" data-id="${escapeHtml(x.id)}">Unpublish</button>` : ''}
                    <button class="btn btn-outline" data-nr-del="${escapeHtml(x.id)}">Delete</button>
                </td></tr>`).join('') || `<tr><td colspan="4" class="text-secondary">${(d.posts || []).length ? 'No releases for this client.' : 'No releases yet.'} <button class="btn btn-primary" data-nr-new>Write a release</button></td></tr>`;
            const awaiting = (d.posts || []).filter((x: any) => x.status === 'pending').length;
            const hint = !room ? `<div class="card" style="margin-bottom:1rem;"><div class="card-body"><strong>Step 1: choose your newsroom address.</strong> ${owner ? 'Open Newsroom Settings and press Create newsroom. Then write a release.' : 'An organisation owner needs to do this before anything can be published.'}</div></div>`
                : awaiting && owner ? `<div class="card" style="margin-bottom:1rem;"><div class="card-body"><strong>${awaiting} release${awaiting === 1 ? ' is' : 's are'} waiting for your approval.</strong> Press Approve and publish to make ${awaiting === 1 ? 'it' : 'them'} public, or Return to draft to send ${awaiting === 1 ? 'it' : 'them'} back.</div></div>` : '';
            body.innerHTML = `${hint}
                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Newsroom page</h3></div><div class="card-body">
                    ${room ? `<p>Public address: <a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a></p>` : '<p class="text-secondary">Not set up yet. Choose an address to give your organisation a public newsroom.</p>'}
                    ${owner ? `<div class="nr-settings">
                        <div class="form-control"><label for="nr-slug">Address (${escapeHtml(location.origin)}/n/…)</label><input id="nr-slug" class="input" maxlength="40" value="${escapeHtml(room?.slug || (authState.org?.name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40))}" placeholder="your-organisation"></div>
                        <div class="form-control"><label for="nr-name">Name shown on the page</label><input id="nr-name" class="input" maxlength="120" value="${escapeHtml(room?.name || authState.org?.name || '')}"></div>
                        <div class="form-control"><label for="nr-email">Press contact email (optional)</label><input id="nr-email" class="input" type="email" value="${escapeHtml(room?.contactEmail || '')}"></div>
                        <div class="form-control"><label for="nr-about">About (optional)</label><textarea id="nr-about" class="textarea" maxlength="1200">${escapeHtml(room?.about || '')}</textarea></div>
                        <button class="btn btn-primary" id="nr-save-settings">${room ? 'Save newsroom' : 'Create newsroom'}</button></div>` : '<p class="text-secondary">An organisation owner sets the address.</p>'}
                </div></div>
                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Releases</h3></div><div class="card-body" style="overflow-x:auto;">
                    <div class="form-control" style="max-width:20rem;"><label for="nr-filter">Show releases for</label><select id="nr-filter" class="select"><option value=""${pick ? '' : ' selected'}>All clients</option><option value="-"${pick === '-' ? ' selected' : ''}>No client</option>${appState.clients.map((c: any) => `<option value="${escapeHtml(c.id)}"${c.id === pick ? ' selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></div>
                    <table class="table"><thead><tr><th>Release</th><th>Status</th><th>Date</th><th></th></tr></thead><tbody>${rows}</tbody></table>
                </div></div>
                <div class="card" id="nr-editor"><div class="card-body pb-0"><h3 id="nr-editor-title">Write a release</h3></div><div class="card-body">
                    <input type="hidden" id="nr-id" value="">
                    <div class="form-control"><label for="nr-client">Client this release is about</label><select id="nr-client" class="select">${clientOptions(appState.currentClientId || null, 'No client (about the organisation)')}</select></div>
                    <details class="nr-ai" open style="margin-bottom:1rem;"><summary><strong>Write it with AI</strong></summary>
                        <div class="form-control"><label for="nr-brief">What is the news? Give the facts: who, what, when, numbers, a quote if you have one</label><textarea id="nr-brief" class="textarea" maxlength="2000" style="min-height:6rem" placeholder="e.g. Launch of our ESG report on 12 Jan. Emissions down 30% since 2022 [replace with your figure]."></textarea></div>
                        <div class="form-control"><label for="nr-lang">Language</label><select id="nr-lang" class="select"><option value="en">English</option><option value="ms">Bahasa Malaysia</option><option value="zh">Simplified Chinese</option><option value="ta">Tamil</option></select></div>
                        <label class="text-secondary" style="display:block;margin-bottom:.5rem;"><input type="checkbox" id="nr-cov"> Also use this client's recent coverage as background (needs a client above)</label>
                        <button class="btn btn-outline" id="nr-ai-go" type="button">Write a draft</button>
                        <p class="text-secondary" style="font-size:0.85rem;" id="nr-ai-note">The AI fills the title and text below. It can get facts, names and quotes wrong, so check every line before you send it for approval.</p>
                    </details>
                    <div class="form-control"><label for="nr-title">Title</label><input id="nr-title" class="input" maxlength="160"></div>
                    <div class="form-control"><label for="nr-summary">Summary (one or two sentences, optional)</label><textarea id="nr-summary" class="textarea" maxlength="400" style="min-height:4rem"></textarea></div>
                    <div class="form-control"><label for="nr-text">Text (a blank line starts a new paragraph)</label><textarea id="nr-text" class="textarea" maxlength="20000" style="min-height:14rem"></textarea></div>
                    <p class="text-secondary" style="font-size:0.85rem;">Tip: draft it in Composer, then paste it here. Saving keeps it as a private draft.</p>
                    <button class="btn btn-primary" id="nr-save">Save draft</button> <button class="btn btn-outline" id="nr-new">Clear</button>
                </div></div>
                <div id="nr-media"></div>`;
            renderMediaKitCard(body.querySelector<HTMLElement>('#nr-media')!, d.posts || []);
            const val = (id: string) => (body.querySelector<HTMLInputElement | HTMLTextAreaElement>('#' + id)!).value;
            const set = (id: string, v: string) => { (body.querySelector<HTMLInputElement | HTMLTextAreaElement>('#' + id)!).value = v; };
            const call = async (url2: string, method: string, payload?: any) => { const o = await readApiJson(await apiFetch(url2, { method, headers: { 'Content-Type': 'application/json' }, ...(payload ? { body: JSON.stringify(payload) } : {}) })); if (o.error) throw new Error(o.error); return o; };
            body.querySelector('#nr-save-settings')?.addEventListener('click', async () => {
                try { await call('/api/newsroom', 'PUT', { slug: val('nr-slug').trim().toLowerCase(), name: val('nr-name'), contactEmail: val('nr-email'), about: val('nr-about') }); showToast('Newsroom saved. Now write your first release.'); container.dataset.nrTab = '0'; renderNewsroomView(); } catch (e: any) { showToast(e.message, 'error'); }
            });
            body.querySelector('#nr-save')?.addEventListener('click', async () => {
                const id = val('nr-id'), payload = { title: val('nr-title'), summary: val('nr-summary'), body: val('nr-text'), clientId: val('nr-client') || null };
                try { if (id) await call('/api/newsroom?id=' + encodeURIComponent(id), 'PATCH', payload); else await call('/api/newsroom', 'POST', payload); showToast(owner ? 'Draft saved. Press Approve and publish when it is ready.' : 'Draft saved. Press Send for approval when it is ready.'); renderNewsroomView(); } catch (e: any) { showToast(e.message, 'error'); }
            });
            body.querySelector('#nr-filter')?.addEventListener('change', (e) => { container.dataset.nrClient = (e.target as HTMLSelectElement).value; renderNewsroomView(); });
            body.querySelector('#nr-ai-go')?.addEventListener('click', async () => {
                const brief = val('nr-brief').trim(), clientId = val('nr-client'), btn = body.querySelector<HTMLButtonElement>('#nr-ai-go')!;
                const useCov = (body.querySelector('#nr-cov') as HTMLInputElement).checked;
                if (!brief && !(useCov && clientId)) { showToast('Describe the news first, or tick the coverage box with a client chosen.', 'error'); return; }
                const run = async () => {
                    btn.disabled = true; btn.textContent = 'Writing…';
                    try {
                        const o = await call('/api/draft', 'POST', { brief, language: val('nr-lang'), format: 'press', variants: 1, ...(useCov && clientId ? { coverage: { clientId } } : {}) });
                        const v = (o.drafts || [])[0]; if (!v) throw new Error('The AI returned no draft. Try again.');
                        set('nr-title', String(v.headline || '').slice(0, 160)); set('nr-text', [v.body, v.cta].filter(Boolean).join('\n\n'));
                        const note = body.querySelector('#nr-ai-note'); if (note) note.textContent = (o.note ? o.note + ' ' : '') + 'AI draft added below. Check the facts, then press Save draft.';
                        showToast('AI draft added. Check it, then save.');
                    } catch (e: any) { showToast(e.message, 'error'); } finally { btn.disabled = false; btn.textContent = 'Write a draft'; }
                };
                if (val('nr-title').trim() || val('nr-text').trim()) showConfirmationModal('Replace the title and text below with a new AI draft?', run); else run();
            });
            const resetForm = () => { ['nr-id', 'nr-title', 'nr-summary', 'nr-text'].forEach((i) => set(i, '')); set('nr-client', appState.currentClientId || ''); (body.querySelector('#nr-editor-title') as HTMLElement).textContent = 'Write a release'; };
            const openEditor = () => { const ed = body.querySelector<HTMLElement>('#nr-editor'); ed?.dispatchEvent(new CustomEvent('ws-open')); ed?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
            body.querySelector('#nr-new')?.addEventListener('click', resetForm);
            body.querySelector('#nr-editor')?.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.ws-drawer__close') && val('nr-id')) resetForm(); });
            body.querySelectorAll<HTMLElement>('[data-nr-new]').forEach((b) => b.addEventListener('click', () => { resetForm(); openEditor(); }));
            body.querySelectorAll<HTMLElement>('[data-nr-edit]').forEach((b) => b.addEventListener('click', () => {
                const x = (d.posts || []).find((q: any) => q.id === b.dataset.nrEdit); if (!x) return;
                set('nr-id', x.id); set('nr-client', x.clientId || ''); set('nr-title', x.title); set('nr-summary', x.summary || ''); set('nr-text', x.body);
                (body.querySelector('#nr-editor-title') as HTMLElement).textContent = 'Edit release';
                openEditor();
            }));
            body.querySelectorAll<HTMLElement>('[data-nr-act]').forEach((b) => b.addEventListener('click', async () => {
                const act = b.dataset.nrAct!, done: Record<string, string> = { submit: 'Sent for approval.', publish: 'Published.', unpublish: 'Unpublished.', reject: 'Returned to draft.' };
                try { await call('/api/newsroom?id=' + encodeURIComponent(b.dataset.id!), 'PATCH', { action: act }); showToast(done[act]); renderNewsroomView(); } catch (e: any) { showToast(e.message, 'error'); }
            }));
            body.querySelectorAll<HTMLElement>('[data-nr-del]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Delete this release? This cannot be undone.', async () => {
                try { await call('/api/newsroom?id=' + encodeURIComponent(b.dataset.nrDel!), 'DELETE'); showToast('Release deleted.'); renderNewsroomView(); } catch (e: any) { showToast(e.message, 'error'); }
            })));
        }

        // ---- Newsroom media kit (functions/api/media-kit.js): press photos, logos and fact sheets for journalists ----
        /** The "Media kit" card under the Newsroom screen: upload with a caption, list (thumbnails for images), rename, attach to a release, copy the public link, delete. */
        async function renderMediaKitCard(el: HTMLElement, posts: any[]) {
            if (!el) return;
            el.innerHTML = `<div class="card mk-card"><div class="card-body pb-0"><h3>Media kit</h3></div><div class="card-body">${loadingHtml('Loading the media kit…')}</div></div>`;
            const box = el.querySelector<HTMLElement>('.card-body:last-child')!;
            let d: any;
            try { d = await readApiJson(await apiFetch('/api/media-kit')); if (d.error) throw new Error(d.error); } catch (e: any) { box.innerHTML = errorHtml(e.message); return; }
            const canWrite = authState.role !== 'viewer', canDelete = !!d.canDelete;
            const mb = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
            const pubUrl = (f: any) => d.newsroomSlug ? `${location.origin}/n/${d.newsroomSlug}/media/${f.id}` : '';
            const isPublic = (f: any) => !!d.newsroomSlug && (!f.postId || f.postStatus === 'published');
            const releaseOptions = (sel: string | null) => `<option value="">General media kit</option>` + posts.map((p: any) => `<option value="${escapeHtml(p.id)}"${p.id === sel ? ' selected' : ''}>Release: ${escapeHtml(p.title)}${p.status === 'published' ? '' : ' (not published)'}</option>`).join('');
            const kind = (t: string) => t === 'application/pdf' ? 'PDF' : t === 'image/svg+xml' ? 'SVG' : t.replace('image/', '').toUpperCase();
            const rows = (d.files || []).map((f: any) => `<li class="mk-item" data-mk-id="${escapeHtml(f.id)}">
                <div class="mk-thumb">${f.image ? `<img src="/api/media-kit?file=${encodeURIComponent(f.id)}" alt="" loading="lazy">` : `<span>${escapeHtml(kind(f.contentType))}</span>`}</div>
                <div class="mk-main">
                    ${canWrite ? `<input class="input" data-mk-name value="${escapeHtml(f.name)}" maxlength="120" aria-label="File name">
                    <input class="input" data-mk-caption value="${escapeHtml(f.caption)}" maxlength="300" placeholder="Caption (shown to journalists)" aria-label="Caption">
                    <select class="select" data-mk-post aria-label="Where it appears">${releaseOptions(f.postId)}</select>` : `<strong>${escapeHtml(f.name)}</strong><div>${escapeHtml(f.caption)}</div>`}
                    <div class="text-secondary mk-meta">${escapeHtml(kind(f.contentType))} · ${mb(f.size)}${f.postId && !f.postTitle ? ' · its release was deleted, so it is not public' : ''} · ${isPublic(f) ? 'Public' : d.newsroomSlug ? 'Public when its release is published' : 'Not public: set up the newsroom address first'}</div>
                </div>
                <div class="mk-actions">
                    ${canWrite ? '<button class="btn btn-outline" data-mk-save>Save</button>' : ''}
                    ${isPublic(f) ? '<button class="btn btn-outline" data-mk-copy>Copy public link</button>' : ''}
                    ${canDelete ? '<button class="btn btn-outline" data-mk-del>Delete</button>' : ''}
                </div></li>`).join('');
            box.innerHTML = `
                <p class="text-secondary">Press photos, logos and fact sheets journalists can download from your newsroom page. Files in the general media kit are public as soon as the newsroom exists; a file attached to a release is public only while that release is published. JPEG, PNG, WebP, SVG or PDF, up to ${mb(d.limits.fileBytes)} each. Using ${mb(d.usage.bytes)} of ${mb(d.limits.orgBytes)}, ${d.usage.files} of ${d.limits.files} files.</p>
                ${canWrite ? `<div class="mk-upload">
                    <div class="form-control"><label for="mk-file">File</label><input id="mk-file" type="file" class="file-input" accept=".jpg,.jpeg,.png,.webp,.svg,.pdf,image/jpeg,image/png,image/webp,image/svg+xml,application/pdf"></div>
                    <div class="form-control"><label for="mk-caption">Caption (optional)</label><input id="mk-caption" class="input" maxlength="300" placeholder="e.g. CEO Aminah Rahman at the Penang launch. Credit: Alpha Comms"></div>
                    <div class="form-control"><label for="mk-post">Where it appears</label><select id="mk-post" class="select">${releaseOptions(null)}</select></div>
                    <button class="btn btn-primary" id="mk-upload">Upload</button></div>` : '<p class="text-secondary">Your role is read-only.</p>'}
                <ul class="mk-list">${rows || '<li class="text-secondary">No files yet.</li>'}</ul>`;
            const refresh = () => renderMediaKitCard(el, posts);
            box.querySelector('#mk-upload')?.addEventListener('click', async () => {
                const input = box.querySelector<HTMLInputElement>('#mk-file')!, file = input.files && input.files[0];
                if (!file) { showToast('Choose a file first.', 'error'); return; }
                if (file.size > d.limits.fileBytes) { showToast(`That file is too large (up to ${mb(d.limits.fileBytes)}).`, 'error'); return; }
                const fd = new FormData();
                fd.append('file', file); fd.append('caption', (box.querySelector<HTMLInputElement>('#mk-caption')!).value);
                const postId = (box.querySelector<HTMLSelectElement>('#mk-post')!).value; if (postId) fd.append('postId', postId);
                const btn = box.querySelector<HTMLButtonElement>('#mk-upload')!; btn.disabled = true; btn.textContent = 'Uploading…';
                try { const o = await readApiJson(await apiFetch('/api/media-kit', { method: 'POST', body: fd })); if (o.error) throw new Error(o.error); showToast('Uploaded.'); refresh(); }
                catch (e: any) { showToast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Upload'; }
            });
            box.querySelectorAll<HTMLElement>('.mk-item').forEach((li) => {
                const id = li.dataset.mkId!, f = (d.files || []).find((x: any) => x.id === id);
                const q = (s: string) => li.querySelector<HTMLInputElement>(s);
                li.querySelector('[data-mk-save]')?.addEventListener('click', async () => {
                    try {
                        const o = await readApiJson(await apiFetch('/api/media-kit?id=' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: q('[data-mk-name]')!.value, caption: q('[data-mk-caption]')!.value, postId: q('[data-mk-post]')!.value || null }) }));
                        if (o.error) throw new Error(o.error); showToast('Saved.'); refresh();
                    } catch (e: any) { showToast(e.message, 'error'); }
                });
                li.querySelector('[data-mk-copy]')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(pubUrl(f)); showToast('Link copied.'); } catch { showToast(pubUrl(f)); } });
                li.querySelector('[data-mk-del]')?.addEventListener('click', () => showConfirmationModal(`Delete ${f ? f.name : 'this file'}? Journalists' links to it stop working. This cannot be undone.`, async () => {
                    try { const o = await readApiJson(await apiFetch('/api/media-kit?id=' + encodeURIComponent(id), { method: 'DELETE' })); if (o.error) throw new Error(o.error); showToast('File deleted.'); refresh(); } catch (e: any) { showToast(e.message, 'error'); }
                }));
            });
        }
        // ---- end newsroom media kit ----

        /** Dashboard > V.Ai: questions answered from this organisation's own coverage, clients, pitches, contacts and work, with sources. */
        const assistantLog: { role: 'user' | 'assistant'; content: string; sources?: any[]; error?: boolean }[] = [];
        function renderAssistantView() {
            const container = document.getElementById('dashboard-assistant-view');
            if (!container) return;
            renderReact(container, <Assistant {...assistantProps()} />);
        }
        const assistantProps = () => ({
            clientName: appState.currentClient?.name || '', badgeHtml: estimateBadge('AI-assisted'), log: assistantLog,
            onLog: (next: typeof assistantLog) => { assistantLog.length = 0; assistantLog.push(...next); },
            ask: async (question: string, history: { role: string; content: string }[]) => {
                const r = await readApiJson(await apiFetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, history, clientId: appState.currentClientId || undefined }) }));
                if (r.error) throw new Error(r.error);
                return { answer: r.answer, sources: r.sources || [] };
            },
        });

        /** Marketing (design board 3): React + Tailwind cards, live API data, owner-only report links. Replaces the string-built card in the shared workflow view; tasks and approvals stay one tab away. */
        function renderMarketingView() {
            const container = document.getElementById('marketing-view');
            if (!container) return;
            const get = async (u: string) => { const o = await readApiJson(await apiFetch(u)); if (o.error) throw new Error(o.error); return o; };
            const call = async (u: string, method: string, payload?: any) => { const o = await readApiJson(await apiFetch(u, { method, headers: { 'Content-Type': 'application/json' }, ...(payload ? { body: JSON.stringify(payload) } : {}) })); if (o.error) throw new Error(o.error); return o; };
            const downloadCsv = async (u: string) => {
                const res = await apiFetch(u);
                if (!res.ok) { const o = await readApiJson(res); throw new Error(o.error || 'Could not download the CSV.'); }
                const blob = await res.blob();
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'campaigns.csv';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            };
            renderReact(container, <Marketing
                api={{ get, call, downloadCsv }}
                role={authState.role}
                clients={(appState.clients || []).map((c: any) => ({ id: c.id, name: c.name }))}
                currentClientId={appState.currentClientId || null}
                notify={(m, kind) => showToast(m, kind || 'success')}
                confirm={(m, onConfirm) => showConfirmationModal(m, onConfirm)}
                onShowTasks={() => switchView('workspace-workflow-view')}
            />);
        }

        /** Workspace > Campaigns & Tasks: campaign folders, tasks, notes and step-by-step approvals for the team. */
        async function renderWorkflowView(focusCampaign = '', containerId = 'workspace-workflow-view') {
            const container = document.getElementById(containerId);
            if (!container) return;
            container.innerHTML = `<div class="view-header"><div><h2>${containerId === 'marketing-view' ? 'Marketing' : 'Campaigns &amp; Tasks'}</h2><p class="text-secondary">${containerId === 'marketing-view' ? 'Agency campaigns for your clients: the goal, the channels, the budget and dates, and the delivery numbers. Change a status to move a campaign along its life. Tasks and approvals for the same campaigns are in Campaigns &amp; Tasks.' : 'Keep each piece of work in a campaign, give tasks to people, and send drafts for approval in order. Only the person whose turn it is can approve.'}</p></div></div><div id="wf-body">${loadingHtml((containerId === 'marketing-view') ? 'Loading marketing campaigns…' : 'Loading campaigns and tasks…')}</div>`;
            const body = container.querySelector<HTMLElement>('#wf-body')!;
            const get = async (u: string) => { const o = await readApiJson(await apiFetch(u)); if (o.error) throw new Error(o.error); return o; };
            const call = async (u: string, method: string, payload?: any) => { const o = await readApiJson(await apiFetch(u, { method, headers: { 'Content-Type': 'application/json' }, ...(payload ? { body: JSON.stringify(payload) } : {}) })); if (o.error) throw new Error(o.error); return o; };
            let camps: any[] = [], tasks: any[] = [], apps: any[] = [], members: any[] = [];
            try {
                const [c, t, a, m] = await Promise.all([get('/api/campaigns'), get('/api/tasks'), get('/api/approvals'), get('/api/team')]);
                camps = c.campaigns || []; tasks = t.tasks || []; apps = a.approvals || []; members = m.members || [];
            } catch (e: any) { body.innerHTML = stateError('load campaigns and tasks', e); document.getElementById('state-retry')?.addEventListener('click', () => renderWorkflowView(filter, containerId)); return; }
            const me = (members.find((x: any) => x.isYou) || {}).id;
            const who = (id: string | null) => { const x = members.find((m: any) => m.id === id); return x ? (x.name || x.email) : ''; };
            const day = (s: string | null) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
            const today = new Date().toISOString().slice(0, 10);
            const memberOpts = (sel = '') => `<option value="">Nobody yet</option>` + members.map((m: any) => `<option value="${escapeHtml(m.id)}"${m.id === sel ? ' selected' : ''}>${escapeHtml(m.name || m.email)}${m.isYou ? ' (you)' : ''}</option>`).join('');
            const campOpts = (sel = '') => `<option value="">No campaign</option>` + camps.filter((c: any) => c.status !== 'closed' || c.id === sel).map((c: any) => `<option value="${escapeHtml(c.id)}"${c.id === sel ? ' selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
            const statusSel = (t: any) => `<select class="select" data-wf-status="${escapeHtml(t.id)}" aria-label="Status of ${escapeHtml(t.title)}">${[['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']].map(([v, l]) => `<option value="${v}"${t.status === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
            const taskRow = (t: any, showWho = true) => `<tr><td><strong>${escapeHtml(t.title)}</strong>${t.linkUrl ? `<div><a href="${escapeHtml(t.linkUrl)}" target="_blank" rel="noopener">Open link</a></div>` : ''}<div class="text-secondary">${escapeHtml(t.campaignName || '')}</div></td>
                ${showWho ? `<td>${escapeHtml(t.assigneeName || '') || '<span class="text-secondary">Nobody</span>'}</td>` : ''}
                <td${t.dueOn && t.dueOn < today && t.status !== 'done' ? ' class="text-danger"' : ''}>${day(t.dueOn) || '<span class="text-secondary">No date</span>'}</td><td>${statusSel(t)}</td>
                <td><button class="btn btn-outline" data-wf-task-del="${escapeHtml(t.id)}">Delete</button></td></tr>`;
            const stepLine = (a: any) => a.steps.map((s: any) => `<span class="ep-badge ${s.status === 'approved' ? 'ep-badge--verified' : s.status === 'pending' ? (s.approverId === a.awaitingUserId ? 'ep-badge--estimate' : 'ep-badge--unverified') : 'ep-badge--unverified'}" title="${escapeHtml(s.comment || '')}">${s.stepOrder}. ${escapeHtml(s.approverName || who(s.approverId))}: ${escapeHtml(s.status.replace('_', ' '))}</span>`).join(' ');
            const appStatus: Record<string, string> = { pending: 'Waiting', approved: 'Approved', changes_requested: 'Changes requested', rejected: 'Rejected', cancelled: 'Cancelled' };
            const waiting = apps.filter((a: any) => a.canDecide);
            const mine = tasks.filter((t: any) => t.assigneeId === me && t.status !== 'done');
            const open = apps.filter((a: any) => a.status === 'pending' && !a.canDecide);
            const closed = apps.filter((a: any) => a.status !== 'pending').slice(0, 10);
            const filter = focusCampaign;
            const shown = tasks.filter((t: any) => !filter || t.campaignId === filter);
            const campName = (camps.find((c: any) => c.id === filter) || {}).name || '';
            let campQ = '';
            let campStatusFilter = '';
            let campClientFilter = '';

            body.innerHTML = `
                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Waiting on you</h3></div><div class="card-body">
                    ${waiting.length ? waiting.map((a: any) => `<div class="wf-approval" style="border:1px solid var(--ps-border, #e2e8f0);border-radius:8px;padding:.8rem;margin-bottom:.75rem;">
                        <strong>${escapeHtml(a.title)}</strong> <span class="text-secondary">from ${escapeHtml(a.requestedByName || '')}${a.campaignName ? ' · ' + escapeHtml(a.campaignName) : ''}</span>
                        ${a.body ? `<p style="white-space:pre-wrap;margin:.5rem 0;">${escapeHtml(a.body)}</p>` : ''}<div style="margin:.4rem 0;">${stepLine(a)}</div>
                        <div class="form-control"><label for="wf-c-${escapeHtml(a.id)}">Comment (needed if you ask for changes or reject)</label><textarea id="wf-c-${escapeHtml(a.id)}" class="textarea" maxlength="2000" style="min-height:3.5rem"></textarea></div>
                        <button class="btn btn-primary" data-wf-decide="approved" data-id="${escapeHtml(a.id)}">Approve</button>
                        <button class="btn btn-outline" data-wf-decide="changes_requested" data-id="${escapeHtml(a.id)}">Ask for changes</button>
                        <button class="btn btn-outline" data-wf-decide="rejected" data-id="${escapeHtml(a.id)}">Reject</button></div>`).join('') : '<p class="text-secondary">Nothing needs your approval.</p>'}
                    ${mine.length ? `<h4 style="margin-top:1rem;">Your open tasks</h4><div style="overflow-x:auto;"><table class="table"><thead><tr><th>Task</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>${mine.map((t: any) => taskRow(t, false)).join('')}</tbody></table></div>` : '<p class="text-secondary">No open tasks are assigned to you.</p>'}
                </div></div>

                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Marketing campaigns</h3></div><div class="card-body">
                    <p class="text-secondary">Agency work for a client: what it is for, where it runs, what it costs, and how it is doing. Change a status to move the campaign along its life: Planning, then Active, then Closed.</p>
                    <p><button class="btn btn-outline" id="wf-camp-csv" type="button">Download CSV</button> <span class="text-secondary" id="wf-camp-csv-msg" role="alert"></span></p>
                    <div class="form-control"><label for="wf-camp-q">Search campaigns</label><input id="wf-camp-q" class="input" type="search" maxlength="120" placeholder="Search by name, client or description" value="${escapeHtml(campQ)}"></div>
                    <div class="form-control"><label for="wf-camp-status-filter">Filter by status</label><select id="wf-camp-status-filter" class="select">${CAMPAIGN_FILTER_STATUSES.map((o) => `<option value="${escapeHtml(o.value)}"${o.value === campStatusFilter ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}</select></div>
                    <div id="wf-camp-list"></div>
                    <div id="wf-camp-links"></div>
                    <div id="wf-camp-form-box"></div>
                </div></div>

                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>${filter ? 'Tasks in ' + escapeHtml(campName || 'this campaign') : 'All tasks'}</h3></div><div class="card-body" style="overflow-x:auto;">
                    <table class="table"><thead><tr><th>Task</th><th>Assigned to</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>${shown.map((t: any) => taskRow(t)).join('') || '<tr><td colspan="5" class="text-secondary">No tasks yet. Add one below.</td></tr>'}</tbody></table>
                </div></div>

                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Approval requests</h3></div><div class="card-body">
                    ${[...open, ...closed].map((a: any) => `<div style="padding:.55rem 0;border-bottom:1px solid var(--ps-border, #e2e8f0);"><strong>${escapeHtml(a.title)}</strong> <span class="text-secondary">${escapeHtml(appStatus[a.status] || a.status)}${a.campaignName ? ' · ' + escapeHtml(a.campaignName) : ''}</span>
                        <div style="margin-top:.3rem;">${stepLine(a)}</div>${a.status === 'pending' && (a.requestedBy === me || authState.role === 'owner') ? `<button class="btn btn-outline" style="margin-top:.4rem;" data-wf-cancel="${escapeHtml(a.id)}">Cancel request</button>` : ''}</div>`).join('') || `<p class="text-secondary">${waiting.length ? 'No other approval requests.' : 'No approval requests yet. Use "Request approval" below.'}</p>`}
                </div></div>

                <div class="wf-forms" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(18rem,1fr));gap:1rem;">
                    <div class="card"><div class="card-body pb-0"><h3>New task</h3></div><div class="card-body">
                        <div class="form-control"><label for="wf-t-title">Task</label><input id="wf-t-title" class="input" maxlength="200" placeholder="Draft the holding statement"></div>
                        <div class="form-control"><label for="wf-t-camp">Campaign</label><select id="wf-t-camp" class="select">${campOpts(filter)}</select></div>
                        <div class="form-control"><label for="wf-t-who">Assign to</label><select id="wf-t-who" class="select">${memberOpts(me)}</select></div>
                        <div class="form-control"><label for="wf-t-due">Due date (optional)</label><input id="wf-t-due" class="input" type="date"></div>
                        <div class="form-control"><label for="wf-t-link">Link (optional)</label><input id="wf-t-link" class="input" type="url" placeholder="https://"></div>
                        <button class="btn btn-primary" id="wf-t-add">Add task</button></div></div>
                    <div class="card"><div class="card-body pb-0"><h3>Request approval</h3></div><div class="card-body">
                        <div class="form-control"><label for="wf-a-title">What needs approving</label><input id="wf-a-title" class="input" maxlength="200" placeholder="Press release v2"></div>
                        <div class="form-control"><label for="wf-a-body">Text or link to review (optional)</label><textarea id="wf-a-body" class="textarea" maxlength="4000" style="min-height:5rem"></textarea></div>
                        <div class="form-control"><label for="wf-a-camp">Campaign</label><select id="wf-a-camp" class="select">${campOpts(filter)}</select></div>
                        ${[1, 2, 3].map((i) => `<div class="form-control"><label for="wf-a-s${i}">Approver ${i}${i > 1 ? ' (optional)' : ''}</label><select id="wf-a-s${i}" class="select">${memberOpts()}</select></div>`).join('')}
                        <button class="btn btn-primary" id="wf-a-add">Send for approval</button></div></div>
                    <div class="card"><div class="card-body pb-0"><h3>Start a campaign</h3></div><div class="card-body">
                        <p class="text-secondary">Use "New campaign" in the Marketing campaigns card above. It asks for the client, the goal, the channels, the budget and the dates.</p>
                        <button class="btn btn-primary" id="wf-c-new-jump" type="button">New campaign</button></div></div>
                </div>`;

            const v = (id: string) => (body.querySelector<HTMLInputElement>('#' + id)!).value;
            const run = async (fn: () => Promise<any>, msg: string, keep = filter) => { try { await fn(); showToast(msg); renderWorkflowView(keep, containerId); } catch (e: any) { showToast(e.message, 'error'); } };
            body.querySelector('#wf-c-new-jump')?.addEventListener('click', () => { container.querySelector('#wf-camp-new')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); showCampaignForm(null); container.querySelector<HTMLInputElement>('#mk-name')?.focus(); });
            body.querySelector('#wf-t-add')?.addEventListener('click', () => run(() => call('/api/tasks', 'POST', { title: v('wf-t-title'), campaignId: v('wf-t-camp') || null, assigneeId: v('wf-t-who') || null, dueOn: v('wf-t-due') || null, linkUrl: v('wf-t-link') || undefined }), 'Task added.'));
            body.querySelector('#wf-a-add')?.addEventListener('click', () => {
                const approverIds = [1, 2, 3].map((i) => v('wf-a-s' + i)).filter(Boolean);
                run(() => call('/api/approvals', 'POST', { title: v('wf-a-title'), body: v('wf-a-body'), campaignId: v('wf-a-camp') || null, approverIds }), 'Sent for approval.');
            });
            body.querySelectorAll<HTMLSelectElement>('[data-wf-status]').forEach((s) => s.addEventListener('change', () => run(() => call('/api/tasks?id=' + encodeURIComponent(s.dataset.wfStatus!), 'PATCH', { status: s.value }), 'Task updated.')));
            body.querySelectorAll<HTMLSelectElement>('[data-wf-camp-status]').forEach((s) => s.addEventListener('change', () => run(() => call('/api/campaigns?id=' + encodeURIComponent(s.dataset.wfCampStatus!), 'PATCH', { status: s.value }), 'Campaign updated.')));
            body.querySelectorAll<HTMLElement>('[data-wf-task-del]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Delete this task?', () => run(() => call('/api/tasks?id=' + encodeURIComponent(b.dataset.wfTaskDel!), 'DELETE'), 'Task deleted.'))));
            body.querySelectorAll<HTMLElement>('[data-wf-camp-del]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Delete this campaign with its tasks, notes and approvals? This cannot be undone.', () => run(() => call('/api/campaigns?id=' + encodeURIComponent(b.dataset.wfCampDel!), 'DELETE'), 'Campaign deleted.', ''))));
            body.querySelectorAll<HTMLElement>('[data-wf-cancel]').forEach((b) => b.addEventListener('click', () => run(() => call('/api/approvals?id=' + encodeURIComponent(b.dataset.wfCancel!), 'PATCH', { cancel: true }), 'Request cancelled.')));
            body.querySelectorAll<HTMLElement>('[data-wf-decide]').forEach((b) => b.addEventListener('click', () => {
                const id = b.dataset.id!, decision = b.dataset.wfDecide!;
                const comment = (body.querySelector<HTMLTextAreaElement>('#wf-c-' + CSS.escape(id))!).value;
                const said: Record<string, string> = { approved: 'Approved.', changes_requested: 'Changes requested.', rejected: 'Rejected.' };
                run(() => call('/api/approvals?id=' + encodeURIComponent(id), 'PATCH', { decision, comment }), said[decision]);
            }));
            // ---- Marketing campaigns: search, filter, view, edit and lifecycle, on the same records as the tasks below ----
            const readOnly = authState.role === 'viewer';
            if (readOnly) { const note = document.createElement('p'); note.className = 'text-secondary'; note.setAttribute('role', 'note'); note.textContent = 'Your role is read-only. You can read campaigns here, but you cannot create or change them. Ask an organisation owner if you need to make changes.'; body.prepend(note); }
            const campList = body.querySelector<HTMLElement>('#wf-camp-list')!;
            const campFormBox = body.querySelector<HTMLElement>('#wf-camp-form-box')!;
            let editingCamp: any = null;
            const campStatusSel = (c: any) => `<select class="select" data-mk-status="${escapeHtml(c.id)}" aria-label="Status of ${escapeHtml(c.name)}">${[['planning', 'Planning'], ['active', 'Active'], ['closed', 'Closed']].map(([v2, l]) => `<option value="${v2}"${c.status === v2 ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
            const campRows = (list: any[]) => list.map((c: any) => {
                const r = campaignRates(c);
                return `<div class="wf-camp" style="border:1px solid var(--ps-border, #e2e8f0);border-radius:8px;padding:.8rem;margin-bottom:.75rem;${c.id === filter ? 'background:var(--surface-light, #f1f5f9);' : ''}">
                    <div><strong>${escapeHtml(c.name)}</strong> <span class="text-secondary">${escapeHtml(campaignStatusLabel(c.status))}${c.clientName ? ' · ' + escapeHtml(c.clientName) : ''}</span></div>
                    ${c.description ? `<p style="margin:.35rem 0;">${escapeHtml(c.description)}</p>` : ''}
                    ${c.goal ? `<p class="text-secondary" style="margin:.35rem 0;">Goal: ${escapeHtml(c.goal)}</p>` : ''}
                    <p class="text-secondary" style="margin:.35rem 0;">${[c.channels ? 'Channels: ' + escapeHtml(c.channels) : '', formatBudget(c.budgetSen), [c.startsOn ? day(c.startsOn) : '', c.endsOn ? day(c.endsOn) : ''].filter(Boolean).join(' – ')].filter(Boolean).join(' · ') || 'No details yet.'}</p>
                    <p class="text-secondary" style="margin:.35rem 0;">${[formatCount(c.impressions) ? 'Reached ' + formatCount(c.impressions) : '', formatCount(c.clicks) ? 'Clicks ' + formatCount(c.clicks) : '', formatRate(r.ctr) ? 'Click rate ' + formatRate(r.ctr) : '', formatCount(c.conversions) ? 'Conversions ' + formatCount(c.conversions) : '', formatRate(r.conv) ? 'Conversion rate ' + formatRate(r.conv) : ''].filter(Boolean).join(' · ') || 'No delivery numbers yet.'}</p>
                    <p class="text-secondary" style="margin:.35rem 0;">Open tasks: ${c.openTasks} · Approvals waiting: ${c.pendingApprovals}</p>
                    ${readOnly ? `<p class="text-secondary">Status: ${escapeHtml(campaignStatusLabel(c.status))}</p>` : `<div class="form-control"><label for="mk-status-${escapeHtml(c.id)}">Status of ${escapeHtml(c.name)}</label>${campStatusSel(c)}</div>`}
                    <button class="btn btn-outline" data-mk-view="${escapeHtml(c.id)}">View</button> ${authState.role === 'owner' ? `<button class="btn btn-outline" data-mk-report="${escapeHtml(c.id)}">Client report</button>` : ''} ${readOnly ? '' : `<button class="btn btn-outline" data-mk-edit="${escapeHtml(c.id)}">Edit</button>`} <button class="btn btn-outline" data-wf-focus="${escapeHtml(c.id)}">${c.id === filter ? 'Show all tasks' : 'Show tasks'}</button> <button class="btn btn-outline" data-wf-notes="${escapeHtml(c.id)}">Notes</button> ${readOnly ? '' : `<button class="btn btn-outline" data-wf-camp-del="${escapeHtml(c.id)}">Delete</button>`}
                    <div id="mk-view-${escapeHtml(c.id)}"></div>
                </div>`;
            }).join('');
            function drawCamps(list: any[]) {
                campList.innerHTML = list.length ? campRows(list) : ((campQ.trim() || campStatusFilter || campClientFilter) ? stateEmpty('No campaigns match', 'No campaign matches your search and filters. Clear the search or choose a different status, then look again.', '<p><button type="button" class="btn btn-primary" id="wf-camp-clear">Clear search and filters</button></p>') : stateEmpty('No campaigns yet', 'Start your first campaign below: give it a name, a client, a goal and dates, then run its tasks here.', ''));
                container.querySelector('#wf-camp-clear')?.addEventListener('click', () => { campQ = ''; campStatusFilter = ''; campClientFilter = ''; const q = body.querySelector<HTMLInputElement>('#wf-camp-q'); if (q) q.value = ''; const s = body.querySelector<HTMLSelectElement>('#wf-camp-status-filter'); if (s) s.value = ''; loadCamps(); });
                campList.querySelectorAll<HTMLSelectElement>('[data-mk-status]').forEach((s) => s.addEventListener('change', () => run(() => call('/api/campaigns?id=' + encodeURIComponent(s.dataset.mkStatus!), 'PATCH', { status: s.value }), 'Campaign status updated.')));
                campList.querySelectorAll<HTMLElement>('[data-mk-edit]').forEach((b) => b.addEventListener('click', () => { const c = camps.find((x: any) => x.id === b.dataset.mkEdit); if (c) showCampaignForm(c); }));
                campList.querySelectorAll<HTMLElement>('[data-mk-view]').forEach((b) => b.addEventListener('click', () => toggleCampView(b.dataset.mkView!)));
                campList.querySelectorAll<HTMLButtonElement>('[data-mk-report]').forEach((b) => b.addEventListener('click', async () => {
                    b.disabled = true;
                    try {
                        const out = await call('/api/campaign-report-shares', 'POST', { campaignId: b.dataset.mkReport! });
                        if (out.error) throw new Error(out.error);
                        try { await navigator.clipboard.writeText(out.url); showToast('Report link copied. It opens a read-only page for your client.'); }
                        catch { showToast('Report link: ' + out.url); }
                        window.open(out.url, '_blank', 'noopener');
                        loadCampLinks();
                    } catch (e: any) { showToast(String(e.message || 'Could not make the report link.'), 'error'); b.disabled = false; }
                }));
                // Owner only: the client report links made for these campaigns. Copy or open a live one again, or revoke it.
                loadCampLinks();
                campList.querySelectorAll<HTMLElement>('[data-wf-focus]').forEach((b) => b.addEventListener('click', () => { if (containerId === 'marketing-view') { switchView('workspace-workflow-view'); } else { renderWorkflowView(b.dataset.wfFocus === filter ? '' : b.dataset.wfFocus!, containerId); } }));
                campList.querySelectorAll<HTMLElement>('[data-wf-camp-del]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Delete this campaign with its tasks, notes and approvals? This cannot be undone.', () => run(() => call('/api/campaigns?id=' + encodeURIComponent(b.dataset.wfCampDel!), 'DELETE'), 'Campaign deleted.', ''))));
                campList.querySelectorAll<HTMLElement>('[data-wf-notes]').forEach((b) => b.addEventListener('click', () => { const cid = b.dataset.wfNotes!; const otherHost = body.querySelector<HTMLElement>('#mk-view-' + CSS.escape(cid)); if (otherHost && containerId === 'marketing-view') { switchView('workspace-workflow-view'); return; } toggleCampNotes(cid); }));
                container.querySelector('#wf-camp-csv')?.addEventListener('click', async () => {
                    const msg = container.querySelector<HTMLElement>('#wf-camp-csv-msg'); if (msg) msg.textContent = '';
                    try {
                        const qs = new URLSearchParams();
                        if (campQ.trim()) qs.set('q', campQ.trim());
                        if (campStatusFilter) qs.set('status', campStatusFilter);
                        if (campClientFilter) qs.set('clientId', campClientFilter);
                        qs.set('format', 'csv');
                        const res = await apiFetch('/api/campaigns?' + qs.toString());
                        if (!res.ok) throw new Error((await readApiJson(res)).error || 'Download failed.');
                        const blob = await res.blob();
                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(blob);
                        a.download = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'campaigns.csv';
                        document.body.appendChild(a); a.click(); a.remove();
                        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
                    } catch (e: any) { if (msg) msg.textContent = String(e.message || 'Download failed.'); }
                });
            }
            async function loadCampLinks() {
                const host = container.querySelector<HTMLElement>('#wf-camp-links');
                if (!host || authState.role !== 'owner') { if (host) host.innerHTML = ''; return; }
                const day = (unix: number | null) => unix ? new Date(unix * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
                host.innerHTML = loadingHtml('Loading client report links…');
                try {
                    const o = await get('/api/campaign-report-shares');
                    const rows = o.shares || [];
                    const now = Date.now() / 1000;
                    const item = (s: any) => {
                        const state = s.revokedAt ? 'Revoked' : s.expiresAt <= now ? 'Expired' : 'Live until ' + day(s.expiresAt);
                        const name = escapeHtml(s.campaign || s.title || 'Campaign report');
                        const sub = s.title && s.campaign ? ' · ' + escapeHtml(s.title) : '';
                        const seen = s.views ? ' · opened ' + s.views + ' time' + (s.views === 1 ? '' : 's') + (s.lastViewedAt ? ', last ' + day(s.lastViewedAt) : '') : '';
                        const btns = [];
                        if (s.url) { btns.push('<button type="button" class="link-button" data-camp-link-copy="' + escapeHtml(s.url) + '">Copy link</button> <button type="button" class="link-button" data-camp-link-open="' + escapeHtml(s.url) + '">Open</button>'); }
                        else if (s.live) { btns.push('<span class="text-secondary">This link was made before links could be read again.</span>'); }
                        if (!s.revokedAt && s.expiresAt > now) btns.push('<button type="button" class="link-button" data-camp-link-revoke="' + escapeHtml(s.id) + '">Revoke</button>');
                        return '<li><strong>' + name + '</strong> <span class="text-secondary">' + sub + ' · ' + state + ' · made ' + day(s.createdAt) + seen + '</span>' + (btns.length ? ' ' + btns.join(' ') : '') + '</li>';
                    };
                    host.innerHTML = '<h4>Client report links</h4><p class="text-secondary">Links you made for these campaigns. A client sees a read-only copy of the campaign when the link was made. Revoke a link and it stops at once.</p>'
                        + (rows.length ? '<ul class="dash-list">' + rows.map(item).join('') + '</ul>'
                            : '<p class="text-secondary">No client report links yet. Choose "Client report" on a campaign to make one.</p>');
                    host.querySelectorAll<HTMLButtonElement>('[data-camp-link-copy]').forEach((b) => b.addEventListener('click', async () => {
                        try { await navigator.clipboard.writeText(b.dataset.campLinkCopy!); showToast('Report link copied.'); }
                        catch { showToast('Report link: ' + b.dataset.campLinkCopy); }
                    }));
                    host.querySelectorAll<HTMLButtonElement>('[data-camp-link-open]').forEach((b) => b.addEventListener('click', () => window.open(b.dataset.campLinkOpen!, '_blank', 'noopener')));
                    host.querySelectorAll<HTMLButtonElement>('[data-camp-link-revoke]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Revoke this link? Anyone who has it will no longer be able to open the report.', async () => {
                        try { const o = await call('/api/campaign-report-shares?id=' + encodeURIComponent(b.dataset.campLinkRevoke!), 'DELETE'); if (o.error) throw new Error(o.error); showToast('Link revoked.'); loadCampLinks(); }
                        catch (e: any) { showToast(String(e.message || 'Could not revoke the link.'), 'error'); }
                    })));
                } catch (e: any) {
                    host.innerHTML = stateError('load client report links', e);
                    host.querySelector('#state-retry')?.addEventListener('click', () => loadCampLinks());
                }
            }
            async function loadCamps() {
                campList.innerHTML = loadingHtml('Loading campaigns…');
                const qs = new URLSearchParams();
                if (campQ.trim()) qs.set('q', campQ.trim());
                if (campStatusFilter) qs.set('status', campStatusFilter);
                if (campClientFilter) qs.set('clientId', campClientFilter);
                try {
                    const o = await get('/api/campaigns' + (qs.toString() ? '?' + qs.toString() : ''));
                    camps = o.campaigns || [];
                    drawCamps(camps);
                } catch (e: any) {
                    campList.innerHTML = stateError('load campaigns', e);
                    container.querySelector('#state-retry')?.addEventListener('click', () => loadCamps());
                }
            }
            async function toggleCampNotes(id: string) {
                const host = body.querySelector<HTMLElement>('#mk-view-' + CSS.escape(id));
                if (!host) return;
                if (host.dataset.notesOpen === '1') { host.innerHTML = ''; host.dataset.notesOpen = ''; return; }
                host.innerHTML = loadingHtml('Loading notes…');
                try {
                    const d = await get(`/api/notes?type=campaign&id=${encodeURIComponent(id)}`);
                    const list = (d.notes || []).map((note: any) => `<div style="padding:.35rem 0;border-bottom:1px solid var(--ps-border, #e2e8f0);"><span style="white-space:pre-wrap;">${escapeHtml(note.body)}</span> <span class="text-secondary">· ${escapeHtml(note.authorName || '')}, ${new Date(note.createdAt * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>`).join('');
                    host.innerHTML = list || stateEmpty('No notes yet', 'Notes on this campaign will appear here when someone adds one.');
                    host.dataset.notesOpen = '1';
                } catch (e: any) {
                    host.innerHTML = stateError('load notes', e);
                    host.querySelector('#state-retry')?.addEventListener('click', () => toggleCampNotes(id));
                }
            }

            function toggleCampView(id: string) {
                const host = body.querySelector<HTMLElement>('#mk-view-' + CSS.escape(id));
                if (!host) return;
                if (host.innerHTML.trim() && host.dataset.notesOpen !== '1') { host.innerHTML = ''; return; }
                host.dataset.notesOpen = '';
                const c = camps.find((x: any) => x.id === id);
                if (!c) return;
                const r = campaignRates(c);
                const rows: [string, string][] = [
                    ['Name', c.name || ''], ['Status', campaignStatusLabel(c.status)], ['Client', c.clientName || 'No client'],
                    ['Goal', c.goal || 'Not set'], ['Channels', c.channels || 'Not set'], ['Budget', formatBudget(c.budgetSen) || 'Not set'],
                    ['Dates', [c.startsOn ? day(c.startsOn) : '', c.endsOn ? day(c.endsOn) : ''].filter(Boolean).join(' – ') || 'No dates'],
                    ['People reached', formatCount(c.impressions) || 'Not recorded'], ['Clicks', formatCount(c.clicks) || 'Not recorded'],
                    ['Click rate', formatRate(r.ctr) || 'Not recorded'], ['Conversions', formatCount(c.conversions) || 'Not recorded'],
                    ['Conversion rate', formatRate(r.conv) || 'Not recorded'], ['Open tasks', String(c.openTasks ?? 0)], ['Approvals waiting', String(c.pendingApprovals ?? 0)],
                ];
                host.innerHTML = `<div style="margin-top:.6rem;"><h4>${escapeHtml(c.name)}</h4><dl>${rows.map(([k, v2]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v2)}</dd></div>`).join('')}</dl>${c.description ? `<p>${escapeHtml(c.description)}</p>` : ''}</div>`;
            }
            function campField(id: string, label: string, value: string, opts: { type?: string; hint?: string; ph?: string; max?: string } = {}) {
                return `<div class="form-control"><label for="${id}">${label}</label><input id="${id}" class="input" type="${opts.type || 'text'}" value="${escapeHtml(value)}"${opts.max ? ` maxlength="${opts.max}"` : ''}${opts.ph ? ` placeholder="${opts.ph}"` : ''}>${opts.hint ? `<p class="text-secondary" id="${id}-hint">${opts.hint}</p>` : ''}<p class="error-message" id="${id}-err" role="alert" hidden></p></div>`;
            }
            function showCampaignForm(c: any) {
                editingCamp = c || null;
                const d: CampaignDraft = c ? campaignToDraft(c) : { name: '', description: '', goal: '', channels: '', clientId: appState.currentClientId || '', status: 'planning', startsOn: '', endsOn: '', budgetRinggit: '', impressions: '', clicks: '', conversions: '' };
                const opts = appState.clients || [];
                const clientOpts = `<option value="">No client</option>` + opts.map((x: any) => `<option value="${escapeHtml(x.id)}"${x.id === d.clientId ? ' selected' : ''}>${escapeHtml(x.name)}</option>`).join('');
                campFormBox.innerHTML = `<div class="card" style="margin-top:1rem;"><div class="card-body pb-0"><h3>${c ? 'Edit campaign' : 'New campaign'}</h3></div><div class="card-body">
                    <p class="error-message" id="mk-form-err" role="alert" hidden></p>
                    ${campField('mk-name', 'Campaign name', d.name, { ph: 'Hari Raya 2027', max: '120' })}
                    <div class="form-control"><label for="mk-client-sel">Client</label><select id="mk-client-sel" class="select">${clientOpts}</select><p class="error-message" id="mk-client-sel-err" role="alert" hidden></p></div>
                    ${campField('mk-goal', 'Goal', d.goal, { ph: 'Raise savings sign-ups', max: '500' })}
                    ${campField('mk-channels', 'Channels', d.channels, { ph: 'Social, radio, email', max: '300' })}
                    ${campField('mk-budget', 'Budget (RM)', d.budgetRinggit, { type: 'text', hint: 'Enter the amount in ringgit, for example 5000. Leave empty if there is no budget.' })}
                    ${campField('mk-impr', 'People reached', d.impressions, { type: 'text', hint: 'How many people saw this campaign. Leave empty if not recorded yet.' })}
                    ${campField('mk-clicks', 'Clicks', d.clicks, { type: 'text', hint: 'How many people clicked. Leave empty if not recorded yet.' })}
                    ${campField('mk-conv', 'Conversions', d.conversions, { type: 'text', hint: 'How many people took the wanted action. Leave empty if not recorded yet.' })}
                    ${campField('mk-start', 'Starts', d.startsOn, { type: 'date' })}
                    ${campField('mk-end', 'Ends', d.endsOn, { type: 'date' })}
                    <div class="form-control"><label for="mk-status-sel">Status</label><select id="mk-status-sel" class="select">${[['planning', 'Planning'], ['active', 'Active'], ['closed', 'Closed']].map(([v2, l]) => `<option value="${v2}"${d.status === v2 ? ' selected' : ''}>${l}</option>`).join('')}</select><p class="error-message" id="mk-status-err" role="alert" hidden></p></div>
                    <div class="form-control"><label for="mk-desc">What it is for (optional)</label><textarea id="mk-desc" class="textarea" maxlength="4000" style="min-height:4rem">${escapeHtml(d.description)}</textarea><p class="error-message" id="mk-desc-err" role="alert" hidden></p></div>
                    <button class="btn btn-primary" id="mk-save" type="button">${c ? 'Save changes' : 'Create campaign'}</button> <button class="btn btn-outline" id="mk-cancel" type="button">Cancel</button>
                </div></div>`;
                const readDraft = (): CampaignDraft => ({
                    name: (body.querySelector<HTMLInputElement>('#mk-name')!).value,
                    description: (body.querySelector<HTMLTextAreaElement>('#mk-desc')!).value,
                    goal: (body.querySelector<HTMLInputElement>('#mk-goal')!).value,
                    channels: (body.querySelector<HTMLInputElement>('#mk-channels')!).value,
                    clientId: (body.querySelector<HTMLSelectElement>('#mk-client-sel')!).value,
                    status: (body.querySelector<HTMLSelectElement>('#mk-status-sel')!).value,
                    startsOn: (body.querySelector<HTMLInputElement>('#mk-start')!).value,
                    endsOn: (body.querySelector<HTMLInputElement>('#mk-end')!).value,
                    budgetRinggit: (body.querySelector<HTMLInputElement>('#mk-budget')!).value,
                    impressions: (body.querySelector<HTMLInputElement>('#mk-impr')!).value,
                    clicks: (body.querySelector<HTMLInputElement>('#mk-clicks')!).value,
                    conversions: (body.querySelector<HTMLInputElement>('#mk-conv')!).value,
                });
                const errIds: Record<string, string> = { name: 'mk-name', clientId: 'mk-client-sel', status: 'mk-status-sel', description: 'mk-desc', goal: 'mk-goal', channels: 'mk-channels', budgetRinggit: 'mk-budget', impressions: 'mk-impr', clicks: 'mk-clicks', conversions: 'mk-conv', startsOn: 'mk-start', endsOn: 'mk-end' };
                body.querySelector('#mk-cancel')?.addEventListener('click', () => { campFormBox.innerHTML = ''; editingCamp = null; });
                body.querySelector('#mk-save')?.addEventListener('click', async () => {
                    const draft = readDraft();
                    const prob = validateCampaign(draft);
                    if (prob) {
                        const fid = errIds[prob.field] || prob.field;
                        const msgId = fid + '-err';
                        if (document.getElementById(msgId)) fieldError(fid, msgId, prob.message);
                        const formErr = document.getElementById('mk-form-err');
                        if (formErr) { formErr.textContent = prob.message; formErr.removeAttribute('hidden'); }
                        return;
                    }
                    Object.values(errIds).forEach((fid) => clearFieldError(fid, fid + '-err'));
                    const saveBtn = body.querySelector<HTMLButtonElement>('#mk-save');
                    if (saveBtn) saveBtn.disabled = true;
                    try {
                        const payload = campaignBody(draft);
                        if (editingCamp) await call('/api/campaigns?id=' + encodeURIComponent(editingCamp.id), 'PATCH', payload);
                        else await call('/api/campaigns', 'POST', payload);
                        showToast(editingCamp ? 'Campaign updated.' : 'Campaign created.');
                        editingCamp = null;
                        campFormBox.innerHTML = '';
                        await loadCamps();
                    } catch (e: any) {
                        const m = String(e.message || 'Could not save the campaign.');
                        const formErr = document.getElementById('mk-form-err');
                        if (formErr) { formErr.textContent = m; formErr.removeAttribute('hidden'); }
                        showToast(m, 'error');
                        if (saveBtn) saveBtn.disabled = false;
                    }
                });
                body.querySelector<HTMLInputElement>('#mk-name')?.focus();
            }
            // Search and filter re-load the list through the API, so the server does the matching.
            body.querySelector<HTMLInputElement>('#wf-camp-q')?.addEventListener('input', () => { campQ = body.querySelector<HTMLInputElement>('#wf-camp-q')!.value; loadCamps(); });
            body.querySelector<HTMLSelectElement>('#wf-camp-status-filter')?.addEventListener('change', () => { campStatusFilter = body.querySelector<HTMLSelectElement>('#wf-camp-status-filter')!.value; loadCamps(); });
            campFormBox.innerHTML = readOnly ? '<p class="text-secondary" style="margin-top:1rem;">Your role is read-only.</p>' : `<p style="margin-top:1rem;"><button class="btn btn-primary" id="wf-camp-new" type="button">New campaign</button></p>`;
            body.querySelector('#wf-camp-new')?.addEventListener('click', () => showCampaignForm(null));
            drawCamps(camps);

            body.querySelectorAll<HTMLElement>('[data-wf-notes]').forEach((b) => b.addEventListener('click', async () => {
                const id = b.dataset.wfNotes!, row = body.querySelector<HTMLElement>('#wf-notes-' + CSS.escape(id))!, cell = row.querySelector('td')!;
                if (!row.classList.contains('view-hidden')) { row.classList.add('view-hidden'); return; }
                row.classList.remove('view-hidden'); cell.innerHTML = loadingHtml('Loading notes…');
                const draw = async () => {
                    try {
                        const d = await get(`/api/notes?type=campaign&id=${encodeURIComponent(id)}`);
                        cell.innerHTML = `${(d.notes || []).map((n: any) => `<div style="padding:.35rem 0;border-bottom:1px solid var(--ps-border, #e2e8f0);"><span style="white-space:pre-wrap;">${escapeHtml(n.body)}</span> <span class="text-secondary">· ${escapeHtml(n.authorName || '')}, ${new Date(n.createdAt * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>`).join('') || '<p class="text-secondary">No notes yet.</p>'}
                            <div class="form-control" style="margin-top:.5rem;"><label for="wf-n-${escapeHtml(id)}">Add a note</label><textarea id="wf-n-${escapeHtml(id)}" class="textarea" maxlength="2000" style="min-height:3rem"></textarea></div><button class="btn btn-outline" data-wf-note-add>Add note</button>`;
                        cell.querySelector('[data-wf-note-add]')?.addEventListener('click', async () => {
                            try { await call('/api/notes', 'POST', { type: 'campaign', id, body: (cell.querySelector<HTMLTextAreaElement>('textarea')!).value }); showToast('Note added.'); draw(); } catch (e: any) { showToast(e.message, 'error'); }
                        });
                    } catch (e: any) { cell.innerHTML = errorHtml(e.message); }
                };
                draw();
            }));
        }

        function renderEngagePrepView() {
            const container = document.getElementById('engage-prep-view');
            if (!container) return;
            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Prep Lab</h2>
                        <p class="text-secondary">Prepare for a media interview, or test how a message may land before you send it.</p>
                    </div>
                </div>
                <div class="seg" role="tablist" aria-label="Prep Lab" style="display:inline-flex;gap:0.25rem;margin-bottom:1rem;">
                    <button type="button" role="tab" id="prep-tab-interview" class="btn btn-primary" aria-selected="true">Interview prep</button>
                    <button type="button" role="tab" id="prep-tab-message" class="btn btn-outline" aria-selected="false">Message test</button>
                </div>
                <div id="prep-interview">
                    <div class="card"><div class="card-body pb-0"><h3>Interview details</h3></div><div class="card-body">
                        <div class="form-control"><label for="prep-topic">Topic or issue</label><input id="prep-topic" class="input input-bordered w-full" maxlength="200" placeholder="e.g., Our response to the data-handling complaint"></div>
                        <div class="form-control"><label for="prep-outlet">Outlet and interviewer (optional)</label><input id="prep-outlet" class="input input-bordered w-full" maxlength="160" placeholder="e.g., Business radio, live, 10 minutes"></div>
                        <div class="form-control"><label for="prep-style">Interviewer style</label><select id="prep-style" class="select select-bordered w-full"><option value="neutral">Neutral</option><option value="probing">Probing</option><option value="hostile">Hostile</option></select></div>
                        <div class="form-control"><label for="prep-points">Points you want to make (optional)</label><textarea id="prep-points" class="textarea textarea-bordered w-full" maxlength="1200" placeholder="One point per line"></textarea></div>
                        <button id="prep-interview-go" class="btn btn-primary" type="button">Prepare me</button>
                    </div></div>
                    <div id="prep-interview-out" style="margin-top:1rem;"></div>
                </div>
                <div id="prep-message" hidden>
                    <div class="card"><div class="card-body pb-0"><h3>Message to test</h3></div><div class="card-body">
                        <div class="form-control"><label for="prep-msg">Message</label><textarea id="prep-msg" class="textarea textarea-bordered w-full" maxlength="2000" placeholder="Paste the statement, post or headline you plan to use"></textarea></div>
                        <div class="form-control"><label for="prep-aud">Audience</label><input id="prep-aud" class="input input-bordered w-full" maxlength="160" placeholder="e.g., Customers in Klang Valley, regulators, staff"></div>
                        <div class="form-control"><label for="prep-ctx">Situation</label><textarea id="prep-ctx" class="textarea textarea-bordered w-full" maxlength="1200" placeholder="What is happening, and why are you saying this now?"></textarea></div>
                        <button id="prep-message-go" class="btn btn-primary" type="button">Test the message</button>
                    </div></div>
                    <div id="prep-message-out" style="margin-top:1rem;"></div>
                </div>`;

            const tabI = document.getElementById('prep-tab-interview') as HTMLButtonElement;
            const tabM = document.getElementById('prep-tab-message') as HTMLButtonElement;
            const showTab = (which: 'interview' | 'message') => {
                (document.getElementById('prep-interview') as HTMLElement).hidden = which !== 'interview';
                (document.getElementById('prep-message') as HTMLElement).hidden = which !== 'message';
                tabI.className = 'btn ' + (which === 'interview' ? 'btn-primary' : 'btn-outline');
                tabM.className = 'btn ' + (which === 'message' ? 'btn-primary' : 'btn-outline');
                tabI.setAttribute('aria-selected', String(which === 'interview'));
                tabM.setAttribute('aria-selected', String(which === 'message'));
            };
            tabI.addEventListener('click', () => showTab('interview'));
            tabM.addEventListener('click', () => showTab('message'));

            const list = (items: any) => (Array.isArray(items) ? items : []).map((x: any) => `<li>${x}</li>`).join('');
            const note = '<p class="text-secondary" style="margin-top:0.75rem;">' + estimateBadge('AI estimate') + ' Written by AI from what you entered and recent coverage. It can be wrong: check every fact, and rehearse with a person.</p>';
            const qa = (q: any) => `<li><strong>${q.question || ''}</strong><br><span class="text-secondary">Why they may ask: ${q.why || ''}</span><br>Suggested answer: ${q.answer || ''}</li>`;

            document.getElementById('prep-interview-go')?.addEventListener('click', async () => {
                const topic = (document.getElementById('prep-topic') as HTMLInputElement).value.trim();
                const outlet = (document.getElementById('prep-outlet') as HTMLInputElement).value.trim();
                const style = (document.getElementById('prep-style') as HTMLSelectElement).value;
                const points = (document.getElementById('prep-points') as HTMLTextAreaElement).value.trim();
                const out = document.getElementById('prep-interview-out')!;
                const btn = document.getElementById('prep-interview-go') as HTMLButtonElement;
                if (!topic) { out.innerHTML = '<p class="error-message">Enter the topic or issue first.</p>'; return; }
                btn.disabled = true; btn.textContent = 'Preparing...';
                out.innerHTML = '<div class="empty-state"><div class="spinner"></div><p>Preparing your briefing...</p></div>';
                try {
                    const prompt = `You are a media-training coach for communications teams in Malaysia. Prepare a briefing for a spokesperson.
Topic: "${topic}"
Outlet and interviewer: "${outlet || 'not given'}"
Interviewer style: ${style}
Points the spokesperson wants to make: "${points || 'none given'}"
Rules: do not invent facts, figures, dates or quotes. Where an answer needs a fact, write [add confirmed fact] instead.
Return a single valid JSON object with these keys:
"likelyQuestions": array of 4 objects, each {"question": string, "why": string, "answer": string}.
"hardQuestions": array of 3 objects of the same shape, the toughest questions this interviewer could ask.
"keyMessages": array of 3 short strings.
"bridges": array of 3 short phrases for returning to a key message.
"avoid": array of 3 strings: things not to say.
"checklist": array of 4 strings to do before the interview.`;
                    const r = await generateJson(prompt);
                    out.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Briefing: ${escapeHtml(topic)}</h3></div><div class="card-body">
                        <h4>Key messages</h4><ul>${list(r.keyMessages)}</ul>
                        <h4>Likely questions</h4><ol>${(r.likelyQuestions || []).map(qa).join('')}</ol>
                        <h4>Hard questions</h4><ol>${(r.hardQuestions || []).map(qa).join('')}</ol>
                        <h4>Bridging phrases</h4><ul>${list(r.bridges)}</ul>
                        <h4>Avoid</h4><ul>${list(r.avoid)}</ul>
                        <h4>Before the interview</h4><ul>${list(r.checklist)}</ul>${note}</div></div>`;
                } catch (e: any) {
                    out.innerHTML = aiFailure('prepare the briefing', e);
                } finally { btn.disabled = false; btn.textContent = 'Prepare me'; }
            });

            document.getElementById('prep-message-go')?.addEventListener('click', async () => {
                const msg = (document.getElementById('prep-msg') as HTMLTextAreaElement).value.trim();
                const aud = (document.getElementById('prep-aud') as HTMLInputElement).value.trim();
                const ctx = (document.getElementById('prep-ctx') as HTMLTextAreaElement).value.trim();
                const out = document.getElementById('prep-message-out')!;
                const btn = document.getElementById('prep-message-go') as HTMLButtonElement;
                if (!msg || !aud) { out.innerHTML = '<p class="error-message">Enter the message and the audience first.</p>'; return; }
                btn.disabled = true; btn.textContent = 'Testing...';
                out.innerHTML = '<div class="empty-state"><div class="spinner"></div><p>Reading the message as your audience might...</p></div>';
                try {
                    const prompt = `You are a communications adviser for Malaysia, aware of its languages, cultures, religions and media. Read this message as the audience would.
Message: "${msg}"
Audience: "${aud}"
Situation: "${ctx || 'not given'}"
Rules: do not give a numeric score or a prediction of outcomes. Do not invent facts about the audience.
Return a single valid JSON object with these keys:
"summary": one sentence on how the message is likely to be read.
"readings": array of 3 objects {"group": string, "reading": string, "tone": one of "Positive","Neutral","Negative","Mixed"}.
"strengths": array of 2-3 strings.
"risks": array of 2-4 strings: ways it could be misread or offend, including language, cultural or religious sensitivities where relevant.
"rewrite": a safer, clearer version of the message.
"askRealPeople": one question to put to a few people from the audience before sending.`;
                    const r = await generateJson(prompt);
                    out.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>How it may land</h3></div><div class="card-body">
                        <p>${r.summary || ''}</p>
                        <h4>Likely readings</h4><ul>${(r.readings || []).map((x: any) => `<li><strong>${x.group || ''}</strong> <span class="badge badge-ghost">${x.tone || ''}</span><br>${x.reading || ''}</li>`).join('')}</ul>
                        <h4>Strengths</h4><ul>${list(r.strengths)}</ul>
                        <h4>Risks</h4><ul>${list(r.risks)}</ul>
                        <h4>Suggested rewrite</h4><p>${r.rewrite || ''}</p>
                        <h4>Ask real people</h4><p>${r.askRealPeople || ''}</p>${note}</div></div>`;
                } catch (e: any) {
                    out.innerHTML = aiFailure('test the message', e);
                } finally { btn.disabled = false; btn.textContent = 'Test the message'; }
            });
        }

        /** Renders Communicate: Campaign Builder View */
        function renderAmplifyCampaignView() {
            const container = document.getElementById('amplify-campaign-view');
            if (!container) return;
            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Campaign Builder</h2>
                        <p class="text-secondary">AI-assisted campaign planning from goal to execution.</p>
                    </div>
                    <button id="export-campaign-pdf-button" class="btn btn-outline" style="display: none;">Export as PDF</button>
                </div>
                <div class="campaign-grid">
                    <div class="card">
                         <div class="card-body pb-0"><h3>Campaign Goal</h3></div>
                         <div class="card-body">
                            <div class="form-control">
                                <label for="campaign-goal-input">What is the primary goal of this campaign?</label>
                                <textarea id="campaign-goal-input" class="textarea textarea-bordered w-full" placeholder="e.g., Launch our new 'Hijau' line of sustainable products to the Malaysian market."></textarea>
                            </div>
                            <button id="build-campaign-button" class="btn btn-primary">Build Campaign</button>
                        </div>
                    </div>
                    <div id="campaign-plan-output">
                        <div class="empty-state">
                            <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5C17.7 10.2 19 9.3 19 8c0-1.7-1.3-3-3-3S13 6.3 13 8c0 1.3 1.3 2.2 2.5 3.5.8.8 1.3 1.5 1.5 2.5"/><path d="M9 12c.2-1 .7-1.7 1.5-2.5C11.7 8.2 13 7.3 13 6c0-1.7-1.3-3-3-3S7 4.3 7 6c0 1.3 1.3 2.2 2.5 3.5.8.8 1.3 1.5 1.5 2.5"/><path d="M9 12v1.5c0 1.5.7 2.8 2 3.5"/><path d="M15 14v1.5c0 1.5-.7 2.8-2 3.5"/><path d="M12 22a2.5 2.5 0 0 1-2-4H8a6 6 0 0 1-6-6 6 6 0 0 1 6-6h8a6 6 0 0 1 6 6 6 6 0 0 1-6 6h-2a2.5 2.5 0 0 1-2 4Z"/></svg>
                            <h4>State Your Goal</h4>
                            <p>Describe your campaign objective, and the AI will generate a strategic plan.</p>
                        </div>
                    </div>
                    <div id="campaign-pitch-link" style="grid-column: 1 / -1;"></div>
                </div>
            `;
            document.getElementById('build-campaign-button')?.addEventListener('click', handleCampaignBuild);
            document.getElementById('export-campaign-pdf-button')?.addEventListener('click', () => handleGenericPdfExport(
                'campaign-plan-output',
                'export-campaign-pdf-button',
                'Campaign Plan',
                { subtitle: 'Campaign planning', notes: ['The plan is an AI-assisted draft for a person to review and adapt. Check every claim before publishing.'] }
            ));
        }
        
        async function handleCampaignBuild() {
            const goal = (document.getElementById('campaign-goal-input') as HTMLTextAreaElement).value;
            const outputContainer = document.getElementById('campaign-plan-output');
            const button = document.getElementById('build-campaign-button') as HTMLButtonElement;
            const exportBtn = document.getElementById('export-campaign-pdf-button');
            const linkBox = document.getElementById('campaign-pitch-link');
            if (!goal || !outputContainer || !button) return;

            button.disabled = true;
            button.innerHTML = '<div class="spinner"></div> Building...';
            if (exportBtn) exportBtn.style.display = 'none';
            if (linkBox) linkBox.innerHTML = '';
            outputContainer.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>AI is building your campaign framework...</p></div>`;

            try {
                const prompt = `
                    You are a campaign strategist. Based on the following goal, create a communications campaign plan.
                    Goal: "${goal}"

                    Return a single valid JSON object with the following keys:
                    1. "campaignName": A creative, catchy name for the campaign.
                    2. "keyMessage": The single most important message the campaign should convey, in one sentence.
                    3. "timeline": An array of 3 objects, each representing a phase of the campaign (e.g., Teaser, Launch, Sustain). Each object must have "phase", "duration" (e.g., "Week 1-2"), and "description" (a brief summary of activities).
                    4. "pitchAngles": An array of 3 to 5 short pitch subject lines (each under 120 characters) that a PR team could send to journalists. Write each the way a journalist would want to read it: specific and newsworthy, one angle of the story per line.
                `;
                const plan = engageCleanPlan(await generateJson(prompt));
                if (!plan) throw new Error('The plan was incomplete.');

                const timelineHtml = plan.timeline.map((item) => `
                    <div class="timeline-item">
                        <h5>${escapeHtml(item.phase)} <span class="text-secondary">(${escapeHtml(item.duration)})</span></h5>
                        <p>${escapeHtml(item.description)}</p>
                    </div>
                `).join('');

                outputContainer.innerHTML = `
                    <div class="card" id="campaign-plan-export-content">
                        <div class="card-body pb-0"><h3>Campaign Plan: ${escapeHtml(plan.campaignName)}</h3></div>
                        <div class="card-body">
                            ${aiDraftHeader('This campaign plan')}
                            <div class="ai-report-section"><h4>Key Message</h4><p>${escapeHtml(plan.keyMessage)}</p></div>
                             <div class="ai-report-section">
                                <h4>Campaign Timeline</h4>
                                <div class="timeline">${timelineHtml}</div>
                             </div>
                             <div class="ai-report-section">
                                <h4>Pitch angles</h4>
                                <ul>${plan.angles.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
                             </div>
                        </div>
                    </div>
                `;
                 if (exportBtn) exportBtn.style.display = 'inline-flex';
                 renderCampaignPitchLink(plan);
            } catch(e) {
                outputContainer.innerHTML = `<div class="empty-state">${aiFailure('build the campaign', e)}</div>`;
            } finally {
                button.disabled = false;
                button.innerHTML = 'Build Campaign';
            }
        }

        /** Under a built plan: edit the proposed angles, then add them to the Pitch Board as drafts tagged with the campaign. */
        function renderCampaignPitchLink(plan: { campaignName: string; angles: string[] }) {
            const box = document.getElementById('campaign-pitch-link');
            if (!box) return;
            box.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Turn this plan into pitches</h3></div><div class="card-body">
                <p class="text-secondary">Edit the angles and untick any you do not want. The rest go to the Pitch Board as drafts under “${escapeHtml(plan.campaignName)}”, ready to be matched with journalists and sent.</p>
                <ul class="cpl">${plan.angles.map((a, i) => `<li><input type="checkbox" data-angle-on="${i}" checked aria-label="Include angle ${i + 1}" /><input class="input input-bordered w-full" data-angle="${i}" value="${escapeHtml(a)}" maxlength="200" aria-label="Pitch angle ${i + 1}" /></li>`).join('')}</ul>
                <div class="form-control" style="max-width:22rem;"><label for="cpl-client">Client</label><select id="cpl-client" class="select select-bordered w-full"><option value="">None</option>${appState.clients.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === appState.currentClientId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></div>
                <button id="cpl-create" class="btn btn-primary">Create draft pitches</button> <span id="cpl-msg" class="error-message" role="alert"></span>
            </div></div>`;
            document.getElementById('cpl-create')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement;
                const msg = document.getElementById('cpl-msg')!;
                const chosen: string[] = [];
                box.querySelectorAll<HTMLInputElement>('[data-angle-on]').forEach((cb) => {
                    const text = (box.querySelector<HTMLInputElement>(`[data-angle="${cb.dataset.angleOn}"]`)?.value || '').trim();
                    if (cb.checked && text) chosen.push(text);
                });
                if (!chosen.length) { msg.textContent = 'Tick at least one angle.'; return; }
                msg.textContent = '';
                btn.disabled = true;
                const clientId = (document.getElementById('cpl-client') as HTMLSelectElement).value || null;
                let made = 0, problem = '';
                for (const subject of chosen) { // one at a time, so the organisation's limits and checks apply to each
                    try {
                        const res = await apiFetch('/api/pitches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject, campaign: plan.campaignName, clientId, status: 'Drafted' }) });
                        const out = await readApiJson(res);
                        if (out.error) { problem = out.error; break; }
                        made++;
                    } catch (e: any) { problem = e.message || 'Could not add the pitch.'; break; }
                }
                if (!made) { btn.disabled = false; msg.textContent = problem || 'Nothing was added.'; return; }
                box.innerHTML = `<div class="card"><div class="card-body"><p><strong>${made} draft pitch${made === 1 ? '' : 'es'} added</strong> under “${escapeHtml(plan.campaignName)}”.${problem ? ` <span class="error-message">The rest were not added: ${escapeHtml(problem)}</span>` : ''}</p>
                    <button id="cpl-open" class="btn btn-primary">Open the Pitch Board</button></div></div>`;
                document.getElementById('cpl-open')?.addEventListener('click', () => { pitchCampaign = plan.campaignName; pitchView = 'board'; pitchScope = 'all'; switchView('outreach-pitches-view'); });
            });
        }

        // --- COMPOSER: campaign copy in four languages, in the organisation's brand voice ---
        let composerLast: { id: string | null; drafts: any[]; language: string; note?: string } | null = null;

        async function renderAmplifyComposerView() {
            const container = document.getElementById('amplify-composer-view');
            if (!container) return;
            const opt = (list: { value: string; label: string }[], cur: string) => list.map(o => `<option value="${o.value}" ${o.value === cur ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Composer</h2>
                    <p class="text-secondary">Write campaign copy in English, Bahasa Malaysia, Chinese or Tamil, in your organisation's voice. The copy is written by AI as a first draft: check every fact and figure before you use it.</p>
                </div></div>
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>What do you need written?</h3></div>
                    <div class="card-body">
                        <div class="form-control"><label for="cmp-brief">Brief</label>
                            <textarea id="cmp-brief" class="textarea textarea-bordered w-full" rows="4" maxlength="2000" placeholder="e.g. Launch of our new ESG report for investors and journalists. Key point: emissions down 30% since 2022 [replace with your figure]."></textarea>
                            <div class="text-secondary" style="font-size:0.8rem;"><span id="cmp-count">0</span> / 2000</div></div>
                        <div class="cmp-fields">
                            <div class="form-control"><label for="cmp-language">Language</label><select id="cmp-language" class="select select-bordered w-full">${opt(COMPOSER_LANGUAGES, 'en')}</select></div>
                            <div class="form-control"><label for="cmp-format">Format</label><select id="cmp-format" class="select select-bordered w-full">${opt(COMPOSER_FORMATS, 'general')}</select></div>
                            <div class="form-control"><label for="cmp-variants">Options</label><select id="cmp-variants" class="select select-bordered w-full">${[1, 2, 3, 4, 5].map(n => `<option ${n === 3 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
                            <div class="form-control"><label for="cmp-quality">Quality</label><select id="cmp-quality" class="select select-bordered w-full" aria-describedby="cmp-quality-hint">${COMPOSER_QUALITIES.map(q => `<option value="${q.value}" ${q.value === 'standard' ? 'selected' : ''}>${escapeHtml(q.label)}</option>`).join('')}</select><p id="cmp-quality-hint" class="text-secondary" style="font-size:0.8rem;margin:0.35rem 0 0;">${escapeHtml(COMPOSER_QUALITIES[0].hint)}</p></div>
                            <div class="form-control"><label for="cmp-tone">Tone for this draft (optional)</label><input id="cmp-tone" class="input input-bordered w-full" maxlength="120" placeholder="Uses your brand voice if empty" /></div>
                            <div class="form-control"><label for="cmp-campaign">Campaign (optional)</label><input id="cmp-campaign" class="input input-bordered w-full" maxlength="120" placeholder="Tags pitches you create" /></div>
                            <div class="form-control"><label for="cmp-client">Client (optional)</label><select id="cmp-client" class="select select-bordered w-full"><option value="">None</option>${appState.clients.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === appState.currentClientId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></div>
                        </div>
                        <button id="cmp-go" class="btn btn-primary">Write the copy</button> <span id="cmp-msg" class="error-message" role="alert"></span>
                    </div>
                </div>
                <details class="card cmp-voice" style="margin-bottom:1.5rem;">
                    <summary class="card-body pb-0"><h3>Brand voice</h3><span class="text-secondary" id="cmp-voice-state">Applied to every draft your team writes</span></summary>
                    <div class="card-body">
                        <div class="cmp-fields">
                            <div class="form-control"><label for="bv-tone">Tone</label><input id="bv-tone" class="input input-bordered w-full" maxlength="120" placeholder="e.g. confident, warm, no jargon" /></div>
                            <div class="form-control"><label for="bv-level">Reading level</label><input id="bv-level" class="input input-bordered w-full" maxlength="60" placeholder="e.g. plain language, Grade 8" /></div>
                        </div>
                        <div class="form-control"><label for="bv-banned">Words and phrases to never use (one per line, or separated by commas)</label><textarea id="bv-banned" class="textarea textarea-bordered w-full" rows="3" placeholder="cheap&#10;world-class&#10;revolutionary"></textarea></div>
                        <div class="form-control"><label for="bv-examples">Examples of past copy that sounds like you (up to 3, separated by a line with only ---)</label><textarea id="bv-examples" class="textarea textarea-bordered w-full" rows="6"></textarea></div>
                        <button id="bv-save" class="btn btn-primary">Save brand voice</button> <span id="bv-msg" role="status" class="text-secondary"></span>
                        <p class="text-secondary" style="font-size:0.8rem;margin-top:0.75rem;">Only an organisation owner can save changes. Everyone on the team uses the saved voice.</p>
                    </div>
                </details>
                <div id="cmp-results" aria-live="polite"></div>
                <div class="card" style="margin-top:1.5rem;"><div class="card-body pb-0"><h3>Recent drafts</h3></div><div class="card-body" id="cmp-history"><div class="spinner"></div></div></div>`;

            const brief = document.getElementById('cmp-brief') as HTMLTextAreaElement;
            const count = document.getElementById('cmp-count')!;
            const msg = document.getElementById('cmp-msg')!;
            const results = document.getElementById('cmp-results')!;
            const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
            brief.addEventListener('input', () => { count.textContent = String(brief.value.length); });
            // The picker holds the short name only; the chosen quality explains itself below it, so nothing is cut off.
            const quality = document.getElementById('cmp-quality') as HTMLSelectElement | null;
            const qualityHint = document.getElementById('cmp-quality-hint');
            quality?.addEventListener('change', () => {
                const q = COMPOSER_QUALITIES.find((x) => x.value === quality.value);
                if (q && qualityHint) qualityHint.textContent = q.hint;
            });
            // A new campaign name makes an old "which one?" choice stale.
            document.getElementById('cmp-campaign')?.addEventListener('input', () => { const box = document.getElementById('cmp-campaign-pick'); if (box) { box.hidden = true; box.innerHTML = ''; } });

            // --- the people a draft can go to for approval ---
            let composerMembers: any[] = [];
            try { composerMembers = (await readApiJson(await apiFetch('/api/team'))).members || []; } catch { /* sending is still offered; the server names the problem */ }
            const approverOptions = `<option value="">Choose an approver</option>` + composerMembers.map((m: any) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name || m.email)}${m.isYou ? ' (you)' : ''}</option>`).join('');

            // --- brand voice ---
            const fillVoice = (b: any) => {
                (document.getElementById('bv-tone') as HTMLInputElement).value = b.tone || '';
                (document.getElementById('bv-level') as HTMLInputElement).value = b.readingLevel || '';
                (document.getElementById('bv-banned') as HTMLTextAreaElement).value = (b.bannedWords || []).join('\n');
                (document.getElementById('bv-examples') as HTMLTextAreaElement).value = examplesToText(b.examples || []);
            };
            try {
                const vr = await readApiJson(await apiFetch('/api/brand-voice'));
                if (vr && vr.brand) {
                    fillVoice(vr.brand);
                    document.getElementById('cmp-voice-state')!.textContent = vr.set ? 'Saved. Applied to every draft your team writes.' : 'Not set yet. Add your tone and banned words to keep copy on-brand.';
                    if (vr.brand.tone) (document.getElementById('cmp-tone') as HTMLInputElement).placeholder = vr.brand.tone;
                }
            } catch { /* the form still works without it */ }
            document.getElementById('bv-save')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement, out = document.getElementById('bv-msg')!;
                btn.disabled = true; out.textContent = ''; out.className = 'text-secondary';
                try {
                    const res = await apiFetch('/api/brand-voice', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                        tone: val('bv-tone'), readingLevel: val('bv-level'), bannedWords: bannedFromText(val('bv-banned')), examples: examplesFromText(val('bv-examples')) }) });
                    const body = await readApiJson(res);
                    if (body.error) throw new Error(body.error);
                    fillVoice(body.brand);
                    out.textContent = 'Saved. It now applies to every draft your team writes.';
                    document.getElementById('cmp-voice-state')!.textContent = 'Saved. Applied to every draft your team writes.';
                } catch (e: any) { out.className = 'error-message'; out.textContent = e.message || 'Could not save.'; }
                btn.disabled = false;
            });

            // --- the options, side by side ---
            const paintResults = () => {
                if (!composerLast) { results.innerHTML = ''; return; }
                const lang = langAttr(composerLast.language);
                const cards = composerLast.drafts.map((d: any, i: number) => `
                    <article class="card vcard" data-vcard="${i}">
                        <div class="vcard__head"><strong>Option ${i + 1}</strong></div>
                        ${(d.warnings || []).map((w: string) => `<p class="vcard__warn" role="note">${escapeHtml(w)}</p>`).join('')}
                        ${d.raw ? '<p class="vcard__warn" role="note">This came back as one block of text. Edit it into a headline and body, or write the copy again.</p>' : ''}
                        <label class="vcard__label" for="vh-${i}">Headline</label><textarea id="vh-${i}" class="textarea textarea-bordered w-full" rows="2" lang="${lang}" data-vf="headline">${escapeHtml(d.headline)}</textarea>
                        <label class="vcard__label" for="vb-${i}">Body</label><textarea id="vb-${i}" class="textarea textarea-bordered w-full" rows="7" lang="${lang}" data-vf="body">${escapeHtml(d.body)}</textarea>
                        <label class="vcard__label" for="vc-${i}">Call to action</label><input id="vc-${i}" class="input input-bordered w-full" lang="${lang}" data-vf="cta" value="${escapeHtml(d.cta)}" />
                        <label class="vcard__label" for="vt-${i}">Hashtags</label><input id="vt-${i}" class="input input-bordered w-full" lang="${lang}" data-vf="hashtags" value="${escapeHtml((d.hashtags || []).join(' '))}" />
                        <div class="vcard__actions"><button class="btn btn-primary" data-copy-variant="${i}">Copy</button><button class="btn btn-outline" data-to-pitch="${i}">Add to Pitch Board</button><button class="btn btn-outline" data-send-approval="${i}">Send for approval</button></div>
                    </article>`).join('');
                results.innerHTML = `<div class="view-header" style="margin-bottom:0.75rem;"><div><h3>Your options</h3><p class="text-secondary" style="margin:0;">Edit anything, then copy it, add it to the Pitch Board, or send it for approval.${composerLast.note ? ` <strong>${escapeHtml(composerLast.note)}</strong>` : ''}</p></div></div>
                    <div class="card" style="margin-bottom:1rem;"><div class="card-body"><p class="text-secondary" style="margin:0 0 0.5rem;">Who approves? Up to three people, in order.</p>
                        <div class="cmp-fields">${[1, 2, 3].map((n) => `<div class="form-control"><label for="cmp-ap${n}">Approver ${n}${n > 1 ? ' (optional)' : ''}</label><select id="cmp-ap${n}" class="select select-bordered w-full">${approverOptions}</select></div>`).join('')}</div>
                        <div id="cmp-campaign-pick" hidden></div></div></div>
                    <div class="vgrid">${cards}</div>`;
                const read = (i: number) => {
                    const f = (k: string) => (results.querySelector<HTMLInputElement>(`[data-vcard="${i}"] [data-vf="${k}"]`)?.value || '');
                    return { headline: f('headline'), body: f('body'), cta: f('cta'), hashtags: tagsFromText(f('hashtags')) };
                };
                results.querySelectorAll<HTMLElement>('[data-copy-variant]').forEach(b => b.addEventListener('click', () => copyText(variantText(read(Number(b.dataset.copyVariant))))));
                results.querySelectorAll<HTMLButtonElement>('[data-to-pitch]').forEach(b => b.addEventListener('click', async () => {
                    const v = read(Number(b.dataset.toPitch));
                    const subject = pitchSubject(v);
                    if (!subject) { showToast('Add a headline or some text first.', 'error'); return; }
                    b.disabled = true;
                    try {
                        const res = await apiFetch('/api/pitches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                            subject, campaign: val('cmp-campaign'), clientId: val('cmp-client') || null, status: 'Drafted', notes: variantText(v).slice(0, 1000) }) });
                        const out = await readApiJson(res);
                        if (out.error) throw new Error(out.error);
                        showToast('Added to the Pitch Board as a draft.');
                    } catch (e: any) { showToast(e.message || 'Could not add the pitch.', 'error'); b.disabled = false; }
                }));
                results.querySelectorAll<HTMLButtonElement>('[data-send-approval]').forEach(b => b.addEventListener('click', async () => {
                    const i = Number(b.dataset.sendApproval);
                    const v = read(i);
                    if (!variantText(v).trim()) { showToast('Add a headline or some text first.', 'error'); return; }
                    const approverIds = [1, 2, 3].map((n) => (document.getElementById('cmp-ap' + n) as HTMLSelectElement | null)?.value || '').filter(Boolean);
                    if (!approverIds.length) { showToast('Choose at least one approver before you send.', 'error'); return; }
                    // The campaign box holds a name, because it also tags pitches. An approval needs the campaign id.
                    const campaignName = val('cmp-campaign').trim(), clientId = val('cmp-client');
                    let campaignId: string | null = null;
                    if (campaignName) {
                        // Fetched now, so a campaign created in another tab is found at once.
                        let campaigns: any[];
                        try { campaigns = (await readApiJson(await apiFetch('/api/campaigns'))).campaigns || []; }
                        catch { showToast('Could not load your campaigns. Reload the page and try again.', 'error'); return; }
                        const named = campaigns.filter((c: any) => String(c.name || '').trim().toLowerCase() === campaignName.toLowerCase());
                        const sameClient = named.filter((c: any) => clientId && c.clientId === clientId);
                        const choices = sameClient.length ? sameClient : named;   // the client narrows the list; if it matches nothing, use all
                        if (!choices.length) { showToast(`No campaign is called “${campaignName}”. Create it in Campaigns & Tasks first, or clear the box.`, 'error'); return; }
                        // More than one campaign has this name? Ask which one. Never take the first match.
                        const pick = document.getElementById('cmp-campaign-pick-sel') as HTMLSelectElement | null;
                        const chosen = choices.length === 1 ? choices[0] : choices.find((c: any) => c.id === (pick?.value || ''));
                        if (!chosen) {
                            const box = document.getElementById('cmp-campaign-pick')!;
                            box.hidden = false;
                            box.innerHTML = `<div class="form-control"><label for="cmp-campaign-pick-sel">${choices.length} campaigns are called “${escapeHtml(campaignName)}”. Which one?</label><select id="cmp-campaign-pick-sel" class="select select-bordered w-full"><option value="">Choose a campaign</option>${choices.map((c: any) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${c.clientName ? ` — ${escapeHtml(c.clientName)}` : ' — no client'}${c.createdAt ? ` (created ${new Date(c.createdAt * 1000).toLocaleDateString()})` : ''}</option>`).join('')}</select></div>`;
                            box.scrollIntoView({ block: 'center', behavior: 'smooth' });
                            showToast('More than one campaign has that name. Choose the one you want, then press Send for approval again.', 'error');
                            return;
                        }
                        if (clientId && chosen.clientId && chosen.clientId !== clientId) { showToast('That campaign belongs to a different client. Pick the right campaign, or clear the client.', 'error'); return; }
                        campaignId = chosen.id;
                    }
                    b.disabled = true;
                    try {
                        const res = await apiFetch('/api/approvals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                            title: pitchSubject(v), body: variantText(v), approverIds, campaignId }) });
                        const out = await readApiJson(res);
                        if (out.error) throw new Error(out.error);
                        const waited = approverIds.map((id) => (composerMembers.find((m: any) => m.id === id) || {}).name || 'your approver');
                        const actions = results.querySelector<HTMLElement>(`[data-vcard="${i}"] .vcard__actions`);
                        if (actions) {
                            actions.innerHTML = `<p class="text-secondary" style="margin:0;">Waiting on ${escapeHtml(waited.join(', then '))}</p><button type="button" class="btn btn-outline" data-open-approvals>Open Campaigns &amp; Tasks</button>`;
                            actions.querySelector('[data-open-approvals]')?.addEventListener('click', () => switchView('workspace-workflow-view'));
                        }
                        showToast('Sent for approval.');
                    } catch (e: any) { showToast(e.message || 'Could not send it for approval.', 'error'); b.disabled = false; }
                }));
            };
            paintResults();

            document.getElementById('cmp-go')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement;
                if (!brief.value.trim()) { msg.textContent = 'Write a brief first: what is the campaign, who is it for, and what should it achieve?'; return; }
                msg.textContent = '';
                btn.disabled = true; btn.textContent = 'Writing…';
                results.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Writing your options…</p></div>`;
                try {
                    const res = await apiFetch('/api/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                        brief: brief.value, language: val('cmp-language'), format: val('cmp-format'), variants: Number(val('cmp-variants')), quality: val('cmp-quality'), tone: val('cmp-tone') }) });
                    const out = await readApiJson(res);
                    if (!out.success) throw new Error(out.error || 'Could not write the copy.');
                    composerLast = { id: out.id || null, drafts: out.drafts, language: out.language, note: out.note };
                    paintResults();
                    loadHistory();
                } catch (e: any) {
                    results.innerHTML = '';
                    msg.textContent = e.message || 'Could not write the copy. Try again.';
                }
                btn.disabled = false; btn.textContent = 'Write the copy';
            });

            // --- recent drafts ---
            const historyBox = document.getElementById('cmp-history')!;
            async function loadHistory() {
                try {
                    const body = await readApiJson(await apiFetch('/api/draft'));
                    const list: any[] = body.drafts || [];
                    historyBox.innerHTML = list.length ? `<ul class="cmp-history">${list.map((h, i) => `<li><div><strong>${escapeHtml((h.brief || '').slice(0, 110))}${(h.brief || '').length > 110 ? '…' : ''}</strong>
                            <div class="text-secondary">${escapeHtml((COMPOSER_LANGUAGES.find(l => l.value === h.language) || { label: h.language }).label)} · ${(h.drafts || []).length} option${(h.drafts || []).length === 1 ? '' : 's'} · ${escapeHtml(fmtWhen(h.createdAt))}</div></div>
                            <button class="btn btn-outline" data-open-draft="${i}">Open</button></li>`).join('')}</ul>`
                        : '<p class="text-secondary">Nothing yet. Your drafts are kept here so you can come back to them.</p>';
                    historyBox.querySelectorAll<HTMLElement>('[data-open-draft]').forEach(b => b.addEventListener('click', () => {
                        const h = list[Number(b.dataset.openDraft)];
                        composerLast = { id: h.id, drafts: h.drafts, language: h.language };
                        paintResults();
                        results.scrollIntoView({ block: 'start' });
                    }));
                } catch { historyBox.innerHTML = `<p class="error-message" role="alert">Could not load your recent drafts. Reload the page to try again; your current draft is not affected.</p>`; }
            }
            loadHistory();
        }

        // --- AUDIO COVERAGE: play a clip, read the transcript with brand mentions highlighted, jump to any mention ---
        let audioFilter: 'all' | 'Positive' | 'Negative' = 'all';
        let audioPdfClip: { t: any; segs: AudioSegment[]; mentions: AudioMention[] } | null = null; // the clip on screen, for Export PDF
        let audioCurrentId: string | null = null;

        async function renderAudioView(opts: { containerId?: string; videoOnly?: boolean } = {}) {
            const container = document.getElementById(opts.containerId || 'signal-audio-view');
            if (!container) return;
            container.innerHTML = `<div class="view-header"><div><h2>${opts.videoOnly ? 'Video Analysis' : 'Audio Coverage'}</h2><p class="text-secondary">${opts.videoOnly ? 'Upload a video or paste a link to a video file. The app reads the sound, writes the transcript, finds every mention of a brand, and looks at six still frames for clients shown on screen but never spoken. Sentiment is an AI estimate, not a fact: listen before you rely on it.' : 'Play a broadcast or podcast clip, read the transcript, and jump to every mention of a brand. Sentiment is an AI estimate, not a fact: listen before you rely on it.'}</p></div><button type="button" id="au-pdf" class="btn btn-outline">Export PDF</button></div>
                <details class="card pnew" id="au-add" style="margin-bottom:1rem;"><summary class="card-body pb-0"><h3>Add a clip</h3></summary><div class="card-body">
                    <p class="text-secondary">${opts.videoOnly ? 'Upload a video clip (about 4 minutes) or paste a direct link to a video file. A page on YouTube, Facebook or TikTok is not a file: save the video and upload it.' : 'Upload a broadcast or podcast clip, or a video clip (audio up to 8 MB; video up to about 4 minutes).'} For a video, its sound and six still frames are taken in your browser, and the video itself is not uploaded. AI transcribes the sound, your clients' names are searched for, and each spoken mention is rated, with a short summary and topics. The frames are checked for on-screen text and logos, which can reveal a client that is shown but never spoken; those are marked "On screen" and are not rated. Only six moments are looked at, so something shown between them is missed. This takes about a minute. Check the transcript before you rely on it.</p>
                    <div class="cmp-fields">
                        <div class="form-control"><label for="au-file">${opts.videoOnly ? 'Video file' : 'Audio or video file'}</label><input id="au-file" type="file" accept="${opts.videoOnly ? 'video/*' : 'audio/*,video/*'}" class="input input-bordered w-full" /></div>
                        <div class="form-control"><label for="au-source">Where it is from</label><input id="au-source" class="input input-bordered w-full" maxlength="120" placeholder="e.g. Bernama Radio, morning news" /></div>
                        <div class="form-control"><label for="au-lang">Language</label><select id="au-lang" class="select select-bordered w-full"><option value="auto">Detect it</option><option value="en">English</option><option value="ms">Bahasa Malaysia</option><option value="zh">中文</option><option value="ta">தமிழ்</option></select></div>
                    </div>
                    <button id="au-upload" class="btn btn-primary" type="button">Upload and transcribe</button> <span id="au-msg" class="text-secondary" role="status"></span>
                    <div class="form-control" style="margin-top:1rem;"><label for="au-link">Or a link to the file</label><input id="au-link" type="url" class="input input-bordered w-full" placeholder="https://example.com/episode.mp3" /><p class="text-secondary" style="font-size:.85rem;margin:.25rem 0 0;">${opts.videoOnly ? 'A direct link to a video file, up to 8 MB. A page on YouTube, Facebook, TikTok or similar is not a file: save the video and upload it above.' : 'A direct link to an audio or video file, up to 8 MB. A page on YouTube, Facebook, TikTok or similar is not a file: save the video and upload it above.'}</p></div>
                    <button id="au-link-go" class="btn btn-outline" type="button">Fetch and transcribe</button> <span id="au-link-msg" class="text-secondary" role="status"></span>
                </div></details>
                <div id="au-body"><div class="card"><div class="card-body"><div class="skeleton skeleton--title"></div><div class="skeleton skeleton--chart"></div><div class="skeleton skeleton--row"></div></div></div></div>`;
            // Export PDF: a written report of the clip on screen (summary, next step for the client, mentions, chapters, quotes, transcript), not a picture of the player.
            document.getElementById('au-pdf')?.addEventListener('click', (ev) => runDataReport(ev.currentTarget as HTMLButtonElement, async () => {
                const c = audioPdfClip;
                if (!c) throw new Error('Open a clip first.');
                let ins: any = {};
                try { const r = await apiFetch('/api/audio-insights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.t.id }) }); const o = await r.json(); if (r.ok) ins = o; } catch { /* the report is still written without chapters and a next step */ }
                const now = new Date(), tm = (s: number) => fmtAudioTime(Number(s) || 0);
                const clientName = appState.currentClient?.name || (ins.clients && ins.clients.length === 1 ? ins.clients[0] : '');
                const spokenOrScreen = (m: AudioMention) => (m as any).via === 'screen';
                buildClipPdf(jspdf.jsPDF, {
                    org: authState.org?.name || '', client: clientName, reference: reportReference(now), generated: now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
                    kind: c.t.kind === 'video' ? 'video' : 'audio', source: c.t.source || '', language: c.t.language || 'auto', durationSec: c.t.durationSec || 0,
                    addedLabel: c.t.createdAt ? new Date(c.t.createdAt * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '',
                    summary: decodeEntities(c.t.summary || ''), topics: (c.t.topics || []).map((x: string) => decodeEntities(x)),
                    mentions: c.mentions.map((m) => ({ time: tm(m.startSec), entity: m.entity, sentiment: m.sentiment, confidence: m.confidence != null && !spokenOrScreen(m) ? Math.round(Number(m.confidence) * 100) + '%' : '', via: (m as any).via || 'speech', context: decodeEntities(m.context || '') })),
                    chapters: (ins.chapters || []).map((x: any) => ({ time: tm(x.t), title: decodeEntities(x.title) })), quotes: (ins.quotes || []).map((x: any) => ({ time: tm(x.t), text: decodeEntities(x.text) })),
                    talkingPoints: (ins.talkingPoints || []).map((x: string) => decodeEntities(x)), action: decodeEntities(ins.action || ''), clients: ins.clients || [],
                    transcript: c.segs.map((s) => ({ time: tm(s.start), text: decodeEntities(s.text) })),
                    onScreen: c.mentions.filter(spokenOrScreen).map((m) => decodeEntities(m.context || '')).filter(Boolean),
                    visual: c.t.visual || null,
                }).save(reportFileName(c.t.kind === 'video' ? 'Video Coverage' : 'Audio Coverage', clientName, now));
            }));
            document.getElementById('au-upload')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement, msg = document.getElementById('au-msg')!;
                const file = (document.getElementById('au-file') as HTMLInputElement).files?.[0];
                const src = (document.getElementById('au-source') as HTMLInputElement).value.trim();
                msg.className = 'error-message';
                if (!file) { msg.textContent = 'Choose an audio or video file.'; return; }
                const video = isVideoFile(file);
                if (!video && file.size > MAX_UPLOAD_BYTES) { msg.textContent = 'That clip is over 8 MB. Trim it or save it at a lower quality.'; return; }
                if (!src) { msg.textContent = 'Say where the clip is from.'; return; }
                btn.disabled = true; msg.className = 'text-secondary'; msg.textContent = video ? 'Reading the sound from the video…' : 'Transcribing… this can take a minute.';
                try {
                    let payload: BodyInit = file, type = file.type || 'audio/mpeg';
                    if (video) { const { wav } = await extractWav(file); payload = wav; type = 'audio/wav'; msg.textContent = 'Transcribing… this can take a minute.'; }
                    const res = await apiFetch(`/api/audio?source=${encodeURIComponent(src)}&language=${encodeURIComponent((document.getElementById('au-lang') as HTMLSelectElement).value)}${video ? '&kind=video' : ''}`, { method: 'POST', headers: { 'Content-Type': type }, body: payload });
                    const out = await readApiJson(res);
                    if (out.error) throw new Error(out.error);
                    audioCurrentId = out.id;
                    let screen = '';
                    if (video) { // keep the picture too: through Stream when it is set up (any size), otherwise up to 50 MB in our own storage
                        msg.textContent = 'Saving the video…';
                        let saved = false;
                        try {
                            const cfg = await readApiJson(await apiFetch('/api/stream'));
                            if (cfg.enabled) {
                                const up = await readApiJson(await apiFetch('/api/stream', { method: 'POST' }));
                                if (!up.error) {
                                    const fd = new FormData(); fd.append('file', file);
                                    const sent = await fetch(up.uploadURL, { method: 'POST', body: fd });
                                    if (sent.ok) { const ln = await readApiJson(await apiFetch('/api/stream', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clipId: out.id, uid: up.uid }) })); saved = !ln.error; }
                                }
                            }
                        } catch { /* fall back below */ }
                        if (!saved && file.size <= 50 * 1024 * 1024) {
                            try { await apiFetch(`/api/audio-file?id=${encodeURIComponent(out.id)}`, { method: 'POST', headers: { 'Content-Type': file.type || 'video/mp4' }, body: file }); } catch { /* the clip stands with its sound only */ }
                        }
                    }
                    if (video) { // a few frames, to find a client shown or named on screen but never spoken
                        msg.textContent = 'Looking at the video…';
                        const frames = await extractFrames(file);
                        if (frames.length) {
                            try {
                                const fr = await readApiJson(await apiFetch(`/api/audio-frames?id=${encodeURIComponent(out.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frames }) }));
                                if (!fr.error && fr.mentions) screen = ` ${fr.mentions} seen on screen.`;
                            } catch { /* the speech analysis stands without it */ }
                        }
                    }
                    showToast(`Clip added. ${out.mentions} mention${out.mentions === 1 ? '' : 's'} found.${screen}`);
                    renderAudioView(opts);
                } catch (e: any) { msg.className = 'error-message'; msg.textContent = e.message || 'Could not add the clip.'; btn.disabled = false; }
            });
            // A link to a media file: the server fetches it, transcribes it and finds mentions, the same as an upload.
            document.getElementById('au-link-go')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement, msg = document.getElementById('au-link-msg')!;
                const link = (document.getElementById('au-link') as HTMLInputElement).value.trim();
                const src = (document.getElementById('au-source') as HTMLInputElement).value.trim();
                msg.className = 'error-message';
                if (!link.toLowerCase().startsWith('https://')) { msg.textContent = 'Paste a link that starts with https://.'; return; }
                btn.disabled = true; msg.className = 'text-secondary'; msg.textContent = 'Fetching and transcribing… this can take a minute.';
                try {
                    const res = await apiFetch(`/api/audio?url=${encodeURIComponent(link)}&source=${encodeURIComponent(src)}&language=${encodeURIComponent((document.getElementById('au-lang') as HTMLSelectElement).value)}`, { method: 'POST' });
                    const out = await readApiJson(res);
                    if (out.error) throw new Error(out.error);
                    audioCurrentId = out.id;
                    showToast(`Clip added. ${out.mentions} mention${out.mentions === 1 ? '' : 's'} found.`);
                    renderAudioView(opts);
                } catch (e: any) { msg.className = 'error-message'; msg.textContent = e.message || 'Could not add the clip.'; btn.disabled = false; }
            });
            const body = document.getElementById('au-body')!;
            const fail = (msg: string, retry: () => void) => { body.innerHTML = `<div class="empty-state"><h4>Couldn't load audio coverage</h4><p>${escapeHtml(msg)}</p><button id="au-retry" class="btn btn-primary" type="button">Try again</button></div>`; document.getElementById('au-retry')?.addEventListener('click', retry); };
            let list: any[];
            try {
                const out = await readApiJson(await apiFetch('/api/audio'));
                if (out.error) throw new Error(out.error);
                list = out.transcripts || [];
            } catch (e: any) { fail(e.message, () => renderAudioView(opts)); return; }
            if (!list.length) { body.innerHTML = `<div class="empty-state"><h4>${opts.videoOnly ? 'No videos yet' : 'No audio coverage yet'}</h4><p>${opts.videoOnly ? 'Add a video above: upload a video file or paste a direct link to one. It is transcribed, searched for your clients\' names, and checked frame by frame for clients shown on screen.' : 'Open “Add a clip” above to upload a broadcast or podcast clip. It is transcribed and searched for your clients\' names.'}</p></div>`; const addBox = document.getElementById('au-add'); if (addBox instanceof HTMLDetailsElement) addBox.open = true; return; }
            if (!audioCurrentId || !list.some((t) => t.id === audioCurrentId)) audioCurrentId = list[0].id;
            await showAudioClip(body, list, fail);
        }

        /** The visual analysis of a video clip: scorecard, one thumbnail per frame, a risk bar per check, and what was read on screen. Shown only when the clip has one. */
        function visualCardHtml(v: any): string {
            if (!v || !Array.isArray(v.frames)) return '';
            const P = plainText, sev = (x: string) => (x === 'High' ? 'high' : x === 'Medium' ? 'medium' : x === 'Low' ? 'low' : 'safe');
            const lvl = (x: string) => (x === 'High' ? 3 : x === 'Medium' ? 2 : x === 'Low' ? 1 : 0);
            const checks: any[] = Array.isArray(v.riskChecks) ? v.riskChecks : [];
            const frames: any[] = v.frames;
            const bars = checks.map((c) => `<div class="vv-item"><div class="vv-bar"><span class="vv-bar__name">${escapeHtml(P(c.check))}</span><span class="vv-bar__track" aria-hidden="true"><i class="vv-bar__fill vv-bar__fill--${sev(c.severity)}" style="width:${Math.round(lvl(c.severity) / 3 * 100)}%"></i></span><strong class="vv-bar__val vv-bar__val--${sev(c.severity)}">${c.severity === 'None' ? 'Clear' : escapeHtml(String(c.severity))}</strong></div>${c.severity !== 'None' ? `<p class="text-secondary vv-bar__note">${escapeHtml(P(c.details))} (seen at ${fmtAudioTime(Number(c.t) || 0)})</p>` : ''}</div>`).join('');
            const strip = frames.map((f) => `<figure class="vv-frame vv-frame--${sev(f.worst)}">${f.thumb ? `<img src="data:image/jpeg;base64,${escapeHtml(String(f.thumb))}" alt="Frame at ${fmtAudioTime(Number(f.t) || 0)}" loading="lazy" />` : ''}<figcaption><button type="button" class="link-button" data-seek="${Number(f.t) || 0}">${fmtAudioTime(Number(f.t) || 0)}</button> <span class="vv-bar__val vv-bar__val--${sev(f.worst)}">${f.worst === 'None' ? 'Clear' : escapeHtml(String(f.worst))}</span><br>${escapeHtml(P(f.description))}</figcaption></figure>`).join('');
            const chips = (a: any[]) => (a || []).map((x) => `<span class="au-chip au-chip--neu">${escapeHtml(P(x))}</span>`).join(' ');
            return `<div class="card"><div class="card-body pb-0"><h3>Visual analysis ${estimateBadge()}</h3></div><div class="card-body">
                <div class="vv-kpis"><div><span>Brand safety</span><strong>${escapeHtml(String(v.brandSafety || 'Neutral'))}</strong></div><div><span>Highest risk</span><strong>${escapeHtml(String(v.worst || 'None'))}</strong></div><div><span>Checks flagged</span><strong>${Number(v.flagged) || 0} of ${checks.length}</strong></div><div><span>Frames read</span><strong>${Number(v.framesAnalysed) || 0} of ${Number(v.framesRead) || frames.length}</strong></div></div>
                <div class="vv-strip">${strip}</div>
                ${checks.length ? `<h4>Risk profile</h4><div class="vv-bars">${bars}</div>` : ''}
                ${(v.text || []).length ? `<h4>Text seen on screen</h4><div class="vv-chips">${chips(v.text)}</div>` : ''}
                ${(v.logos || []).length ? `<h4>Logos seen</h4><div class="vv-chips">${chips(v.logos)}</div>` : ''}
                <p class="text-secondary" style="font-size:.8rem;">Six moments were looked at, so anything shown between them is missed. The AI does not identify people and does not say whether the video is real. Check before you use it.</p>
            </div></div>`;
        }

        async function showAudioClip(body: HTMLElement, list: any[], fail: (m: string, r: () => void) => void) {
            const id = audioCurrentId!;
            let det: any;
            try {
                const out = await readApiJson(await apiFetch(`/api/audio?id=${encodeURIComponent(id)}`));
                if (out.error) throw new Error(out.error);
                det = out;
            } catch (e: any) { fail(e.message, () => showAudioClip(body, list, fail)); return; }
            const t = det.transcript, mentions: AudioMention[] = det.mentions || [];
            const segs: AudioSegment[] = t.segments || [];
            audioPdfClip = { t, segs, mentions };
            const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const markOf = (s: string) => AUDIO_MARK[(s as 'Positive') || 'Neutral'] || AUDIO_MARK.Neutral;
            const mentionBtn = (m: AudioMention, text: string) => { const k = markOf(m.sentiment); return `<button type="button" class="au-mention au-mention--${k.cls}" data-mention="${escapeHtml(m.id)}" aria-label="${escapeHtml(audioMentionLabel(m))}" title="${escapeHtml((m.context || '') + (m.confidence != null ? ` (confidence ${Math.round(m.confidence * 100)}%)` : ''))}">${escapeHtml(text)}<span class="au-mention__mark" aria-hidden="true"> ${k.symbol}</span></button>`; };
            const transcript = segs.length ? segs.map((s, i) => `<p class="au-seg" data-seg="${i}" data-start="${s.start}"><button type="button" class="au-seg__time" data-seek="${s.start}" aria-label="Play from ${fmtAudioTime(s.start)}">${fmtAudioTime(s.start)}</button> ${splitAudioSegment(s, i, segs, mentions).map((p) => p.mention ? mentionBtn(p.mention, p.text) : escapeHtml(p.text)).join('')}</p>`).join('') : '<p class="text-secondary">There is no transcript for this clip.</p>';
            const tickHtml = audioTicks(t.durationSec, mentions).map((k) => `<button type="button" class="au-tick au-tick--${markOf(k.sentiment).cls}" style="left:${k.pct}%" data-tick="${escapeHtml(k.id)}" aria-label="Jump to mention at ${fmtAudioTime((mentions.find((m) => m.id === k.id) || { startSec: 0 }).startSec)}"></button>`).join('');
            const ribbonHtml = audioRibbon(t.durationSec, mentions).map((r) => `<i class="au-r au-r--${r.sentiment ? markOf(r.sentiment).cls : 'none'}"></i>`).join('');
            const listHtml = () => { const shown = filterAudioMentions(mentions, audioFilter); return shown.length ? `<ul class="au-list">${shown.map((m) => { const k = markOf(m.sentiment); return `<li><div><strong>${escapeHtml(m.entity)}</strong> ${m.via === 'screen' ? '<span class="au-chip au-chip--neu">On screen</span>' : `<span class="au-chip au-chip--${k.cls}">${k.symbol} ${k.label}</span>`}<div class="text-secondary au-list__ctx">${escapeHtml(m.context || '')}</div></div><button type="button" class="btn btn-outline" data-jump="${escapeHtml(m.id)}" aria-label="Jump to ${escapeHtml(audioMentionLabel(m))}">${fmtAudioTime(m.startSec)}</button></li>`; }).join('')}</ul>` : '<p class="text-secondary">No mentions match this filter.</p>'; };
            body.innerHTML = `<div class="au-pick"><label for="au-clip" class="sr-only">Clip</label><select id="au-clip" class="select select-bordered w-full">${list.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === id ? 'selected' : ''}>${c.kind === 'video' ? 'Video · ' : ''}${escapeHtml(c.source)} · ${escapeHtml(fmtWhen(c.createdAt))} · ${c.mentions} mention${c.mentions === 1 ? '' : 's'}</option>`).join('')}</select><button id="au-save-clip" class="btn btn-outline" type="button">Save to Clippings</button><button id="au-delete" class="btn btn-outline" type="button">Delete clip</button></div>
                <div class="au-layout" id="au-root" tabindex="0" aria-label="Audio player. Space plays or pauses, left and right arrows move 5 seconds.">
                    <div class="au-left">
                        ${t.summary || (t.topics || []).length || t.kind === 'video' ? `<div class="card"><div class="card-body pb-0"><h3>About this clip</h3></div><div class="card-body">
                            ${t.kind === 'video' ? `<p class="text-secondary" style="margin-top:0;">A video clip, analysed through what is said, plus on-screen text and logos in six frames. ${t.hasVideo ? 'The video plays below.' : 'Only its sound was kept, so playback is of the sound.'}</p>` : ''}
                            ${t.summary ? `<p>${escapeHtml(t.summary)}</p>` : ''}
                            ${(t.topics || []).length ? `<ul class="pf-flags">${(t.topics as string[]).map((x) => `<li class="pf-flag">${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
                            <p class="text-secondary" style="font-size:0.8rem;margin-bottom:0;">${estimateBadge()} The summary and topics are written by AI from the transcript. Check them before you use them.</p>
                            <p style="margin:0.75rem 0 0;"><button type="button" id="au-insights-btn" class="btn btn-outline btn-sm">Chapters and key quotes</button></p><div id="au-insights" aria-live="polite"></div></div></div>` : ''}
                        <div class="card"><div class="card-body">
                            ${t.hasStream && !t.hasVideo ? '<div id="au-stream" class="au-stream" role="region" aria-label="Video player" aria-live="polite"><p class="text-secondary">Loading the video…</p></div>' : ''}${t.hasVideo ? `<video id="au-el" class="au-video" controls playsinline preload="metadata" src="/api/audio-file?id=${encodeURIComponent(id)}&video=1"></video>` : t.hasAudio ? `<audio id="au-el" preload="metadata" src="/api/audio-file?id=${encodeURIComponent(id)}"></audio>` : '<p class="vcard__warn" role="note">The audio file is not available for this clip. The transcript is shown without playback.</p>'}
                            <div class="au-track"><div class="au-ribbon" aria-hidden="true">${ribbonHtml}</div><div class="au-ticks">${tickHtml}</div>
                                <input id="au-seek" type="range" min="0" max="${Math.max(1, t.durationSec)}" step="1" value="0" aria-label="Seek" ${t.hasAudio ? '' : 'disabled'} ${t.hasStream && !t.hasVideo ? 'hidden' : ''} /></div>
                            <div class="au-bar" ${t.hasStream && !t.hasVideo ? 'hidden' : ''}><button id="au-play" type="button" class="btn btn-primary" aria-label="Play" ${t.hasAudio ? '' : 'disabled'}>Play</button><span id="au-time" class="au-time">0:00 / ${fmtAudioTime(t.durationSec)}</span>
                                <span class="au-speeds" role="group" aria-label="Speed">${[1, 1.5, 2].map((s) => `<button type="button" class="btn btn-outline" data-speed="${s}" aria-pressed="${s === 1}">${s}×</button>`).join('')}</span></div>
                            <p class="text-secondary au-legend">The ribbon shows where the brand is mentioned: <span class="au-chip au-chip--pos">▲ positive</span> <span class="au-chip au-chip--neu">● neutral</span> <span class="au-chip au-chip--neg">▼ negative</span>. Sentiment is an AI estimate.</p>
                        </div></div>
                        <div class="card"><div class="card-body pb-0"><h3>Mentions (${mentions.length})</h3></div><div class="card-body">
                            ${mentions.length ? `<div class="segment-tabs" role="group" aria-label="Filter mentions">${(['all', 'Positive', 'Negative'] as const).map((f) => `<button type="button" class="segment-tab ${audioFilter === f ? 'active' : ''}" data-filter="${f}" aria-pressed="${audioFilter === f}">${f === 'all' ? 'All' : f}</button>`).join('')}</div><div id="au-mlist">${listHtml()}</div>` : '<p class="text-secondary">No brand mentions detected in this clip.</p>'}
                        </div></div>
                    </div>
                    <div class="card au-right"><div class="card-body pb-0"><h3>Transcript</h3><span class="text-secondary">${escapeHtml(t.source)} · ${escapeHtml(t.language)}</span></div><div class="card-body" id="au-transcript">${transcript}</div></div>
                </div>
                ${t.visual ? `<div class="au-visual">${visualCardHtml(t.visual)}</div>` : ''}`;

            const el = document.getElementById('au-el') as HTMLAudioElement | null;
            const play = document.getElementById('au-play') as HTMLButtonElement, seek = document.getElementById('au-seek') as HTMLInputElement, timeEl = document.getElementById('au-time')!;
            // A video kept in Stream plays in its own private player. Clicking a mention or the transcript reloads it at that second.
            let streamBase = '';
            const streamBox = document.getElementById('au-stream');
            const showStreamAt = (sec: number) => { if (streamBase && streamBox) streamBox.innerHTML = `<iframe class="au-video" src="${escapeHtml(streamBase)}?startTime=${Math.floor(sec)}&autoplay=${sec > 0 ? 'true' : 'false'}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="Video"></iframe>`; };
            if (streamBox) {
                apiFetch(`/api/stream?clip=${encodeURIComponent(id)}`).then(readApiJson).then((r: any) => { if (r.error) throw new Error(r.error); streamBase = r.url; showStreamAt(0); })
                    .catch((e: any) => { streamBox.innerHTML = `<p class="vcard__warn" role="note">${escapeHtml(e.message || 'The video could not be loaded.')} The transcript is still available.</p>`; });
            }
            const seekTo = (sec: number, flashId?: string) => {
                if (el) { el.currentTime = clampAudioTime(sec, t.durationSec); }
                if (streamBase) showStreamAt(clampAudioTime(sec, t.durationSec));
                const idx = activeAudioSegment(segs, sec);
                markActive(idx);
                if (flashId) { const b = body.querySelector<HTMLElement>(`[data-mention="${CSS.escape(flashId)}"]`); if (b && !reduced) { b.classList.remove('au-flash'); void b.offsetWidth; b.classList.add('au-flash'); } b?.focus({ preventScroll: true }); }
            };
            let lastActive = -2;
            const markActive = (idx: number) => {
                if (idx === lastActive) return;
                lastActive = idx;
                body.querySelectorAll('.au-seg.is-active').forEach((n) => n.classList.remove('is-active'));
                const seg = body.querySelector<HTMLElement>(`[data-seg="${idx}"]`);
                if (seg) { seg.classList.add('is-active'); seg.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }); }
            };
            const label = () => { const playing = !!el && !el.paused; play.textContent = playing ? 'Pause' : 'Play'; play.setAttribute('aria-label', playing ? 'Pause' : 'Play'); };
            const tick = () => { if (!el) return; seek.value = String(Math.floor(el.currentTime)); timeEl.textContent = `${fmtAudioTime(el.currentTime)} / ${fmtAudioTime(t.durationSec)}`; markActive(activeAudioSegment(segs, el.currentTime)); };
            el?.addEventListener('timeupdate', tick); el?.addEventListener('play', label); el?.addEventListener('pause', label); el?.addEventListener('ended', label);
            const toggle = () => { if (!el) return; if (el.paused) el.play().catch(() => showToast('Could not play this clip.', 'error')); else el.pause(); };
            play.addEventListener('click', toggle);
            seek.addEventListener('input', () => seekTo(Number(seek.value)));
            body.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => b.addEventListener('click', () => { if (el) el.playbackRate = Number(b.dataset.speed); body.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
            const jump = (mid: string) => { const m = mentions.find((x) => x.id === mid); if (m) { seekTo(m.startSec, m.id); if (el && el.paused) toggle(); } };
            body.querySelectorAll<HTMLElement>('[data-mention]').forEach((b) => b.addEventListener('click', () => jump(b.dataset.mention!)));
            body.querySelectorAll<HTMLElement>('[data-tick]').forEach((b) => b.addEventListener('click', () => jump(b.dataset.tick!)));
            body.querySelectorAll<HTMLElement>('[data-jump]').forEach((b) => b.addEventListener('click', () => jump(b.dataset.jump!)));
            {
                const ib = body.querySelector<HTMLButtonElement>('#au-insights-btn'), io = body.querySelector<HTMLElement>('#au-insights');
                if (ib && io) ib.addEventListener('click', async () => {
                    ib.disabled = true; io.innerHTML = '<p class="text-secondary">Writing chapters and quotes…</p>';
                    try {
                        const r = await readApiJson(await apiFetch('/api/audio-insights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }));
                        const at = (s: number) => `<button type="button" class="link-button" data-seek="${s}">${fmtAudioTime(s)}</button>`;
                        io.innerHTML = (r.chapters.length ? '<h4>Chapters</h4><ul>' + r.chapters.map((c: any) => `<li>${at(c.t)} ${escapeHtml(c.title)}</li>`).join('') + '</ul>' : '')
                            + (r.quotes.length ? '<h4>Key quotes</h4><ul>' + r.quotes.map((q: any) => `<li>${at(q.t)} “${escapeHtml(q.text)}”</li>`).join('') + '</ul>' : '')
                            + (r.talkingPoints.length ? '<h4>Be ready to respond to</h4><ul>' + r.talkingPoints.map((p: string) => `<li>${escapeHtml(p)}</li>`).join('') + '</ul>' : '')
                            + `<p class="text-secondary" style="font-size:0.8rem;">${escapeHtml(r.note)}</p>`;
                        io.querySelectorAll<HTMLElement>('[data-seek]').forEach((sb) => sb.addEventListener('click', () => { seekTo(Number(sb.dataset.seek)); if (el && el.paused) toggle(); }));
                    } catch (e: any) { io.innerHTML = errorHtml(e.message); }
                    ib.disabled = false;
                });
            }
            body.querySelectorAll<HTMLElement>('[data-seek]').forEach((b) => b.addEventListener('click', () => { seekTo(Number(b.dataset.seek)); if (el && el.paused) toggle(); }));
            body.querySelectorAll<HTMLElement>('[data-filter]').forEach((b) => b.addEventListener('click', () => { audioFilter = b.dataset.filter as 'all' | 'Positive' | 'Negative'; showAudioClip(body, list, fail); }));
            // Keeps this clip (its summary, topics and mentions) in the Clippings library; saving it twice opens the same clipping.
            document.getElementById('au-save-clip')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement;
                if (btn.dataset.saved) { switchView('signal-clippings-view'); return; }
                btn.disabled = true;
                try {
                    const out = await readApiJson(await apiFetch(`/api/clippings?fromTranscript=${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
                    if (out.error) throw new Error(out.error);
                    btn.dataset.saved = '1'; btn.textContent = 'Open in Clippings';
                    showToast(out.existing ? 'This clip is already in Clippings.' : 'Saved to Clippings.');
                } catch (e: any) { showToast(e.message || 'Could not save the clip.', 'error'); } finally { btn.disabled = false; }
            });
            document.getElementById('au-delete')?.addEventListener('click', () => showConfirmationModal('Delete this clip, its transcript and its mentions? This cannot be undone.', async () => {
                await apiFetch(`/api/audio?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
                audioCurrentId = null;
                renderAudioView(document.getElementById('signal-video-view')?.contains(body) ? { containerId: 'signal-video-view', videoOnly: true } : {});
            }));
            document.getElementById('au-clip')?.addEventListener('change', (e) => { audioCurrentId = (e.target as HTMLSelectElement).value; showAudioClip(body, list, fail); });
            document.getElementById('au-root')?.addEventListener('keydown', (e) => {
                const tg = e.target as HTMLElement;
                if (!el || tg.closest('input, select, textarea') ) return;
                if (e.key === ' ' && !tg.closest('button')) { e.preventDefault(); toggle(); }
                else if (e.key === 'ArrowRight' && !tg.closest('input')) { e.preventDefault(); seekTo(audioSeekBy(el.currentTime, 5, t.durationSec)); }
                else if (e.key === 'ArrowLeft' && !tg.closest('input')) { e.preventDefault(); seekTo(audioSeekBy(el.currentTime, -5, t.durationSec)); }
            });
        }

        /** Renders Due Diligence: Entity Vetting View */
        /**
         * Handles the entity due diligence process.
         */





        // --- MEASURE: AMEC Barcelona Principles 4.0 ---
        const INTEL_AUDIENCES = ['Government & Regulators', 'Business & Industry', 'Investors & Markets', 'Consumers & Public',
            'Civil Society & NGOs', 'Workforce & Unions', 'General public interest'];
        const MEASURE_METRICS: { [key: string]: string } = {
            volume: 'Coverage volume (articles)',
            positive_share: 'Positive share of coverage (%)',
            negative_share: 'Negative share of coverage (%)',
            net_sentiment: 'Net sentiment (-100 to +100)',
            share_of_voice: 'Share of voice (%)',
            // The API can save this metric. It is shown with its range so a saved objective reads correctly, but it is not offered in the picker.
            fused_sentiment: 'Combined net sentiment, news + WhatsApp (-100 to +100)',
        };
        const MEASURE_METRIC_CHOICES = ['volume', 'positive_share', 'negative_share', 'net_sentiment', 'share_of_voice'];
        const statusBadge = (s: string) => `<span class="badge ${s === 'Met' ? 'badge-success' : s === 'Behind' ? 'badge-error' : 'badge-ghost'}">${escapeHtml(s)}</span>`;
        const optionList = (items: string[], blank: string) => `<option value="">${blank}</option>` + items.map(i => `<option value="${escapeHtml(i)}">${escapeHtml(i)}</option>`).join('');
        let measureDays = 30;

        /** A read-only client link to the latest approved saved report. The link is shown once here; only its hash is kept. */
        async function shareClientLink() {
            try {
                const list = await readApiJson(await apiFetch('/api/snapshots'));
                if (list.error) throw new Error(list.error);
                const approved = (list.snapshots || []).find((s: any) => s.approval);
                if (!approved) { showToast('No approved report yet. Save and approve one in Measure, then share it with your client.', 'error'); return; }
                const who = (appState.currentClient && appState.currentClient.name) || (authState.org && authState.org.name) || 'Client';
                const out = await readApiJson(await apiFetch('/api/report-shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: approved.key, title: `${who} — communications report` }) }));
                if (out.error) throw new Error(out.error);
                showClientLink(out.url, out.expiresAt);
            } catch (e: any) { showToast(e.message || 'Could not create the client link.', 'error'); }
        }

        function showClientLink(url: string, expiresAt: number) {
            document.getElementById('client-link-dialog')?.remove();
            const dlg = document.createElement('dialog');
            dlg.id = 'client-link-dialog'; dlg.className = 'feedback-dialog';
            dlg.innerHTML = `<form method="dialog"><h3>Client link</h3>
                <p class="text-secondary">Read-only, frozen at the approved report. It expires ${new Date(expiresAt * 1000).toLocaleDateString('en-MY', { dateStyle: 'medium' })}. The link is shown once; copy it now.</p>
                <div class="form-control"><input id="client-link-url" class="input input-bordered w-full" readonly value="${escapeHtml(url)}"></div>
                <div class="feedback-dialog__actions"><button type="button" class="btn btn-outline" id="client-link-copy">Copy link</button><button type="submit" class="btn btn-primary">Done</button></div></form>`;
            document.body.append(dlg);
            dlg.querySelector('#client-link-copy')!.addEventListener('click', async () => {
                try { await navigator.clipboard.writeText(url); showToast('Client link copied.'); } catch { (dlg.querySelector('#client-link-url') as HTMLInputElement).select(); showToast('Copy failed — the link is selected; copy it manually.', 'error'); }
            });
            dlg.showModal();
            (dlg.querySelector('#client-link-url') as HTMLInputElement).select();
        }

        /** Saved report snapshots kept in Cloudflare R2, so results can be shown over time. */
        function setupSnapshots(container: HTMLElement) {
            container.insertAdjacentHTML('beforeend', `<div class="card" style="margin-top:1.5rem;"><div class="card-body pb-0"><h3>Saved snapshots</h3></div><div class="card-body">
                <p class="text-secondary">Keep a dated record of this report to show how results changed over time (Barcelona Principle 7, transparency).</p>
                <button id="snapshot-save" class="btn btn-primary" type="button">Save snapshot</button> <span id="snapshot-msg" class="text-secondary"></span>
                <ul id="snapshot-list" class="dash-list" style="margin-top:1rem;"></ul>
                ${authState.role === 'owner' ? `<div id="share-new" style="margin-top:.75rem;"></div><h4 style="margin-top:1.25rem;">Client report links</h4>
                <p class="text-secondary">A link shows the client a read-only copy of one approved snapshot. It never shows live data, and it stops working when it expires or you revoke it.</p>
                <ul id="share-list" class="dash-list"></ul>` : ''}</div></div>`);
            const list = document.getElementById('snapshot-list')!;
            const msg = document.getElementById('snapshot-msg')!;
            const shareList = document.getElementById('share-list');
            const loadShares = async () => {
                if (!shareList) return;
                try {
                    const r = await readApiJson(await apiFetch('/api/report-shares'));
                    if (r.error) throw new Error(r.error);
                    const now = Date.now() / 1000;
                    shareList.innerHTML = (r.shares || []).map((s: any) => {
                        const state = s.revokedAt ? 'Revoked' : s.expiresAt <= now ? 'Expired' : `Live until ${fmtDay(s.expiresAt)}`;
                        return `<li><strong>${escapeHtml(s.title)}</strong> <span class="text-secondary">· ${escapeHtml(state)} · opened ${s.views} time${s.views === 1 ? '' : 's'}${s.lastViewedAt ? ', last ' + fmtDay(s.lastViewedAt) : ''}</span>${!s.revokedAt && s.expiresAt > now ? ` <button type="button" class="link-button" data-share-revoke="${escapeHtml(s.id)}">Revoke</button>` : ''}</li>`;
                    }).join('') || '<li class="text-secondary">No links yet. Approve a snapshot, then choose "Share with client".</li>';
                    shareList.querySelectorAll<HTMLElement>('[data-share-revoke]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Revoke this link? Anyone who has it will no longer be able to open the report.', async () => {
                        try { const o = await readApiJson(await apiFetch('/api/report-shares?id=' + encodeURIComponent(b.dataset.shareRevoke!), { method: 'DELETE' })); if (o.error) throw new Error(o.error); showToast('Link revoked.'); loadShares(); } catch (e: any) { showToast(e.message, 'error'); }
                    })));
                } catch (e: any) { shareList.innerHTML = `<li class="error-message">${escapeHtml(e.message)}</li>`; }
            };
            const openShareForm = (key: string) => {
                const box = document.getElementById('share-new'); if (!box) return;
                box.innerHTML = `<div class="card"><div class="card-body">
                    <div class="form-control"><label for="share-title">Title the client sees</label><input id="share-title" class="input" maxlength="120" value="${escapeHtml((authState.org?.name || 'Communications') + ' report')}"></div>
                    <div class="form-control"><label for="share-days">Link works for</label><select id="share-days" class="select"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option></select></div>
                    <button type="button" class="btn btn-primary" id="share-make">Create link</button> <button type="button" class="btn btn-outline" id="share-cancel">Cancel</button><div id="share-out" style="margin-top:.6rem;"></div></div></div>`;
                box.querySelector('#share-cancel')?.addEventListener('click', () => { box.innerHTML = ''; });
                box.querySelector('#share-make')?.addEventListener('click', async () => {
                    try {
                        const o = await readApiJson(await apiFetch('/api/report-shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, title: (box.querySelector<HTMLInputElement>('#share-title')!).value, days: Number((box.querySelector<HTMLSelectElement>('#share-days')!).value) }) }));
                        if (o.error) throw new Error(o.error);
                        (box.querySelector('#share-out') as HTMLElement).innerHTML = `<label for="share-url">Copy this link now. It is shown only once.</label><input id="share-url" class="input" readonly value="${escapeHtml(o.url)}"> <button type="button" class="btn btn-outline" id="share-copy">Copy link</button>`;
                        box.querySelector('#share-copy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(o.url); showToast('Link copied.'); } catch { (box.querySelector<HTMLInputElement>('#share-url')!).select(); } });
                        loadShares();
                    } catch (e: any) { showToast(e.message, 'error'); }
                });
                box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            };
            const load = async () => {
                try {
                    const r = await (await apiFetch('/api/snapshots')).json();
                    if (r.error) throw new Error(r.error);
                    list.innerHTML = (r.snapshots || []).map((s: any) => `<li><a href="/api/snapshots?key=${encodeURIComponent(s.key)}" target="_blank" rel="noopener noreferrer">${new Date(s.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</a> <span class="text-secondary">· ${s.articles} articles · ${s.objectivesMet}/${s.objectivesTotal} objectives met</span>${s.approval
                        ? ` <span class="au-chip au-chip--pos" title="Fingerprint (SHA-256) of the saved file when it was approved: ${escapeHtml(s.approval.fingerprint)}">✓ Approved by ${escapeHtml(s.approval.by)} · ${fmtDay(s.approval.at)} · ${escapeHtml(shortFingerprint(s.approval.fingerprint))}</span>${authState.role === 'owner' ? ` <button type="button" class="link-button" data-share="${escapeHtml(s.key)}">Share with client</button>` : ''}`
                        : authState.role === 'owner' ? ` <button type="button" class="link-button" data-approve="${escapeHtml(s.key)}">Approve</button>` : ' <span class="text-secondary">· Not yet approved</span>'}</li>`).join('') || '<li class="text-secondary">No snapshots yet.</li>';
                    document.getElementById('ms-step-snapshot')?.classList.toggle('is-done', (r.snapshots || []).length > 0);
                    list.querySelectorAll<HTMLElement>('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
                        b.setAttribute('disabled', 'true');
                        try { const out = await (await apiFetch(`/api/snapshots?key=${encodeURIComponent(b.dataset.approve!)}`, { method: 'PATCH' })).json(); if (out.error) throw new Error(out.error); showToast('Snapshot approved.'); load(); }
                        catch (e: any) { showToast(e.message || 'Could not approve.', 'error'); b.removeAttribute('disabled'); }
                    }));
                    list.querySelectorAll<HTMLElement>('[data-share]').forEach((b) => b.addEventListener('click', () => openShareForm(b.dataset.share!)));
                } catch (e: any) { list.innerHTML = `<li class="error-message">${escapeHtml(e.message)}</li>`; }
            };
            document.getElementById('snapshot-save')?.addEventListener('click', async () => {
                msg.textContent = 'Saving…';
                try {
                    const r = await (await apiFetch('/api/snapshots', { method: 'POST' })).json();
                    msg.textContent = r.error ? r.error : 'Saved.';
                } catch { msg.textContent = 'Could not save.'; }
                load();
            });
            load();
            loadShares();
        }

        // --- OUTREACH: media list and pitch tracker (per organisation), linked to stored coverage ---
        const fmtDay = (unix: number | null) => unix ? new Date(unix * 1000).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
        const dayInput = (unix: number | null) => unix ? new Date(unix * 1000).toISOString().slice(0, 10) : '';
        const PITCH_TONE: { [k: string]: string } = { Drafted: 'stable', Sent: 'stable', Replied: 'rising', Covered: 'rising', Declined: 'declining' };

        let editingContactId: string | null = null;

        /** One CSV cell for export. A value starting with = + - @ would run as a formula when opened in Excel, so it gets a leading apostrophe. */
        function csvCell(v: any): string {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }

        function downloadContactsCsv(contacts: any[]) {
            const lines = [['Name', 'Outlet', 'Email', 'Beat', 'Notes'].join(',')]
                .concat(contacts.map((c: any) => [c.name, c.outlet, c.email, c.beat, c.notes].map(csvCell).join(',')));
            const blob = new Blob(['﻿' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `media-list-${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        /** A contact's provenance: where it came from, when someone last checked it, and whether they asked not to be contacted. */
        function contactSourceHtml(c: any) {
            const parts: string[] = [];
            if (c.doNotContact) parts.push('<span class="ep-badge ep-badge--unverified">Do not contact</span>');
            const ageDays = c.verifiedAt ? (Date.now() / 1000 - c.verifiedAt) / 86400 : null;
            if (ageDays === null) parts.push('<span class="ep-badge ep-badge--unverified">Not checked</span>');
            else parts.push(`<span class="ep-badge ${ageDays <= 180 ? 'ep-badge--verified' : 'ep-badge--estimate'}" title="${escapeHtml(c.verifiedByName ? 'Checked by ' + c.verifiedByName : '')}">${ageDays <= 180 ? 'Checked' : 'Checked over 6 months ago'} ${fmtDay(c.verifiedAt)}</span>`);
            if (c.sourceNote || c.sourceUrl) parts.push(`<div class="text-secondary">${c.sourceUrl ? `<a href="${escapeHtml(c.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.sourceNote || 'Source')}</a>` : escapeHtml(c.sourceNote)}</div>`);
            const where = [c.languages, c.location].filter(Boolean).join(' · ');
            if (where) parts.push(`<div class="text-secondary">${escapeHtml(where)}</div>`);
            return parts.join(' ');
        }

        /** Media List > Find journalists from coverage: suggests named authors of recent articles; the person picks who to add. */
        async function setupContactFinder() {
            const srcSel = document.getElementById('cf-source') as HTMLSelectElement | null, secSel = document.getElementById('cf-sector') as HTMLSelectElement | null;
            const out = document.getElementById('cf-out')!, msg = document.getElementById('cf-msg')!, btn = document.getElementById('cf-find') as HTMLButtonElement;
            if (!srcSel || !secSel) return;
            try {
                const o = await readApiJson(await apiFetch('/api/contact-finder'));
                if (!o.error) {
                    srcSel.insertAdjacentHTML('beforeend', (o.sources || []).map((s: any) => `<option value="${escapeHtml(s.source)}">${escapeHtml(s.source)} (${s.n})</option>`).join(''));
                    secSel.insertAdjacentHTML('beforeend', (o.sectors || []).map((s: any) => `<option value="${escapeHtml(s.sector)}">${escapeHtml(s.sector)}</option>`).join(''));
                }
            } catch { /* the lists stay at "Any"; searching still works */ }
            let found: any[] = [];
            const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
            btn.addEventListener('click', async () => {
                const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
                btn.disabled = true; msg.textContent = 'Reading recent articles… this can take up to half a minute.'; out.innerHTML = '';
                try {
                    const r = await readApiJson(await apiFetch('/api/contact-finder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: val('cf-source'), sector: val('cf-sector'), q: val('cf-q'), days: Number(val('cf-days')) }) }));
                    if (r.error) throw new Error(r.error);
                    found = r.suggestions || [];
                    const notes = [`Read ${r.scanned} article${r.scanned === 1 ? '' : 's'}: ${r.named} named a journalist, ${r.unnamed} ${r.unnamed === 1 ? 'was a wire or desk story' : 'were wire or desk stories'}`];
                    if (r.refused) notes.push(`${r.refused} could not be read because ${r.refusedBy.length ? r.refusedBy.join(', ') : 'the outlet'} blocks automated reading`);
                    if (r.failed) notes.push(`${r.failed} did not load`);
                    msg.textContent = notes.join('; ') + '.';
                    if (!r.scanned) { out.innerHTML = '<p class="text-secondary">No stored articles match. Try a longer period, another outlet or no keyword.</p>'; return; }
                    if (!found.length) { out.innerHTML = '<p class="text-secondary">No named journalists in these articles. Try another outlet or beat.</p>'; return; }
                    out.innerHTML = `<div style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th><span class="sr-only">Select</span></th><th>Journalist</th><th>Beat</th><th>Recent articles</th></tr></thead><tbody>
                        ${found.map((s: any, i: number) => `<tr><td><input type="checkbox" data-cf="${i}" aria-label="Select ${escapeHtml(s.name)}" ${s.inList ? 'disabled' : ''} /></td>
                            <td><strong>${escapeHtml(s.name)}</strong>${s.inList ? ' <span class="badge badge-ghost">In your list</span>' : ''}<div class="text-secondary">${escapeHtml(s.outlet)}</div>${s.email ? `<div class="text-secondary">${escapeHtml(s.email)} (published by the outlet)</div>` : ''}</td>
                            <td>${escapeHtml(s.beat || '—')}</td>
                            <td>${s.articles.slice(0, 3).map((a: any) => `<div><a href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.title)}</a> <span class="text-secondary">${day(a.publishedAt)}</span></div>`).join('')}${s.articles.length > 3 ? `<div class="text-secondary">and ${s.articles.length - 3} more</div>` : ''}</td></tr>`).join('')}
                        </tbody></table></div>
                        <button id="cf-add" class="btn btn-primary" type="button">Add selected to my list</button>`;
                    document.getElementById('cf-add')?.addEventListener('click', async (e) => {
                        const add = e.currentTarget as HTMLButtonElement;
                        const picked = [...out.querySelectorAll<HTMLInputElement>('[data-cf]:checked')].map((c) => found[Number(c.dataset.cf)]);
                        if (!picked.length) { msg.textContent = 'Select at least one journalist.'; return; }
                        add.disabled = true;
                        let ok = 0; const errs: string[] = [];
                        for (const s of picked) {
                            const a = s.articles[0];
                            const res = await readApiJson(await apiFetch('/api/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: s.name, outlet: s.outlet, beat: s.beat || '', email: s.email || '', sourceNote: `Byline: ${a.title}`.slice(0, 300), sourceUrl: a.url }) }));
                            if (res.error) errs.push(`${s.name}: ${res.error}`); else ok++;
                        }
                        showToast(`Added ${ok} journalist${ok === 1 ? '' : 's'}. Check their details before you pitch.`, errs.length ? 'error' : undefined);
                        if (errs.length) msg.textContent = errs.join(' · ');
                        renderOutreachContactsView();
                    });
                } catch (err: any) { msg.textContent = err.message || 'Could not search.'; }
                finally { btn.disabled = false; }
            });
        }

        async function renderOutreachContactsView() {
            const container = document.getElementById('outreach-contacts-view');
            if (!container) return;
            container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading media list…</p></div>`;
            let contacts: any[], max = 1000;
            try {
                const res = await apiFetch('/api/contacts');
                const body = await readApiJson(res);
                if (body.error) throw new Error(body.error);
                contacts = body.contacts || [];
                max = body.max || max;
            } catch (e: any) {
                container.innerHTML = stateError('load the media list', e);
            document.getElementById('state-retry')?.addEventListener('click', () => renderOutreachContactsView());
                return;
            }
            const rows = contacts.map((c: any) => {
                if (c.id === editingContactId) {
                    const f = (key: string, label: string, val: string, extra = '') => `<input class="input input-bordered w-full" data-edit="${key}" value="${escapeHtml(val || '')}" aria-label="${label}" ${extra} />`;
                    return `<tr>
                        <td>${f('name', 'Name', c.name, 'maxlength="120"')}<div style="margin-top:0.25rem;">${f('outlet', 'Outlet', c.outlet, 'maxlength="120" placeholder="Outlet"')}</div>
                            <div style="margin-top:0.25rem;">${f('notes', 'Notes', c.notes, 'maxlength="1000" placeholder="Notes"')}</div></td>
                        <td>${f('beat', 'Beat', c.beat, 'maxlength="120"')}</td>
                        <td>${f('email', 'Email', c.email, 'type="email" maxlength="254"')}</td>
                        <td>${f('sourceNote', 'Where this came from', c.sourceNote, 'maxlength="300" placeholder="Where this came from"')}<div style="margin-top:0.25rem;">${f('sourceUrl', 'Source link', c.sourceUrl, 'type="url" maxlength="1000" placeholder="https://"')}</div>
                            <div style="margin-top:0.25rem;">${f('languages', 'Languages', c.languages, 'maxlength="80" placeholder="Languages, e.g. BM, EN"')}</div><div style="margin-top:0.25rem;">${f('location', 'Location', c.location, 'maxlength="120" placeholder="Location"')}</div>
                            <label style="display:flex;gap:0.4rem;align-items:center;margin-top:0.35rem;"><input type="checkbox" data-edit-dnc ${c.doNotContact ? 'checked' : ''} /> Do not contact</label></td>
                        <td>${c.pitches}</td>
                        <td><button class="btn btn-primary" data-save-contact="${escapeHtml(c.id)}">Save</button>
                            <button class="btn btn-outline" data-cancel-edit>Cancel</button>
                            <div class="error-message" role="alert" data-edit-msg></div></td>
                    </tr>`;
                }
                return `<tr>
                    <td><strong>${escapeHtml(c.name)}</strong><div class="text-secondary">${escapeHtml(c.outlet || '')}</div>${c.notes ? `<div class="text-secondary">${escapeHtml(c.notes)}</div>` : ''}</td>
                    <td>${escapeHtml(c.beat || '—')}</td>
                    <td>${c.email ? `<a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a>` : '—'}</td>
                    <td>${contactSourceHtml(c)}</td>
                    <td>${c.pitches} <span class="text-secondary">(${c.covered} covered)</span></td>
                    <td><button class="btn btn-outline" data-verify-contact="${escapeHtml(c.id)}" aria-label="Mark ${escapeHtml(c.name)} as checked today">Mark checked</button>
                        <button class="btn btn-outline" data-edit-contact="${escapeHtml(c.id)}" aria-label="Edit ${escapeHtml(c.name)}">Edit</button>
                        <button class="btn btn-outline" data-delete-contact="${escapeHtml(c.id)}" aria-label="Delete ${escapeHtml(c.name)}">Delete</button></td>
                </tr>`;
            }).join('') || `<tr><td colspan="6" class="text-secondary">No contacts yet. Add the journalists and editors you work with, or import a spreadsheet.</td></tr>`;
            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Media List</h2>
                    <p class="text-secondary">Your organisation's private list of journalists and editors. Only your team can see it. Keep to business details and delete anyone who asks to be removed (PDPA).</p>
                </div></div>
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>Add a contact</h3></div>
                    <div class="card-body">
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="ct-name">Name</label><input id="ct-name" class="input input-bordered w-full" maxlength="120" /></div>
                            <div class="form-control"><label for="ct-outlet">Outlet</label><input id="ct-outlet" class="input input-bordered w-full" maxlength="120" placeholder="e.g. The Edge" /></div>
                            <div class="form-control"><label for="ct-beat">Beat</label><input id="ct-beat" class="input input-bordered w-full" maxlength="120" placeholder="e.g. Banking &amp; Finance" /></div>
                            <div class="form-control"><label for="ct-email">Email (optional)</label><input id="ct-email" type="email" class="input input-bordered w-full" maxlength="254" /></div>
                        </div>
                        <div class="form-control"><label for="ct-notes">Notes (optional)</label><input id="ct-notes" class="input input-bordered w-full" maxlength="1000" placeholder="Preferred format, best time to call" /></div>
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="ct-source">Where this came from (optional)</label><input id="ct-source" class="input input-bordered w-full" maxlength="300" placeholder="e.g. Byline on The Edge, 12 Nov" /></div>
                            <div class="form-control"><label for="ct-source-url">Source link (optional)</label><input id="ct-source-url" type="url" class="input input-bordered w-full" maxlength="1000" placeholder="https://" /></div>
                            <div class="form-control"><label for="ct-langs">Languages (optional)</label><input id="ct-langs" class="input input-bordered w-full" maxlength="80" placeholder="e.g. BM, EN" /></div>
                            <div class="form-control"><label for="ct-loc">Location (optional)</label><input id="ct-loc" class="input input-bordered w-full" maxlength="120" placeholder="e.g. Kuala Lumpur" /></div>
                        </div>
                        <label style="display:flex;gap:0.5rem;align-items:center;margin:0.25rem 0 0.75rem;"><input id="ct-checked" type="checkbox" /> I checked these details today</label>
                        <button id="ct-add" class="btn btn-primary">Add contact</button> <span id="ct-msg" class="error-message" role="alert"></span>
                    </div>
                </div>
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>Find journalists from coverage</h3></div>
                    <div class="card-body">
                        <p class="text-secondary">Reads the byline that each recent article publishes and suggests the people who wrote it, with the article as the source. Wire stories (Bernama, Reuters) and desk bylines are left out. An email is shown only if the outlet publishes it on its own site. Nothing is added until you choose.</p>
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="cf-source">Outlet</label><select id="cf-source" class="select select-bordered w-full"><option value="">Any outlet</option></select></div>
                            <div class="form-control"><label for="cf-sector">Beat</label><select id="cf-sector" class="select select-bordered w-full"><option value="">Any beat</option></select></div>
                            <div class="form-control"><label for="cf-q">Headline contains (optional)</label><input id="cf-q" class="input input-bordered w-full" maxlength="80" placeholder="e.g. OPR, banjir, semikonduktor" /></div>
                            <div class="form-control"><label for="cf-days">From the last</label><select id="cf-days" class="select select-bordered w-full"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option></select></div>
                        </div>
                        <button id="cf-find" class="btn btn-primary" type="button">Find journalists</button>
                        <span id="cf-msg" class="text-secondary" role="status" aria-live="polite" style="margin-left:0.5rem;"></span>
                        <div id="cf-out" style="margin-top:0.75rem;"></div>
                    </div>
                </div>
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>Media directory <span class="badge badge-ghost">${MEDIA_DIRECTORY.length} outlets</span></h3></div>
                    <div class="card-body">
                        <p class="text-secondary">A reference list of Malaysian newspapers, news sites, television and radio, in English, Malay, Chinese and Tamil. It lists outlets only: no journalists and no email addresses. It is compiled from public information and can go out of date, so check details before you rely on them. Adding an outlet creates a "newsroom" contact for you to complete with a named journalist and a checked email.</p>
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="md-q">Search</label><input id="md-q" class="input input-bordered w-full" placeholder="Outlet name" /></div>
                            <div class="form-control"><label for="md-type">Type</label><select id="md-type" class="select select-bordered w-full"><option value="">Any type</option>${OUTLET_TYPES.map((t) => `<option value="${t}">${t}</option>`).join('')}</select></div>
                            <div class="form-control"><label for="md-lang">Language</label><select id="md-lang" class="select select-bordered w-full"><option value="">Any language</option>${OUTLET_LANGUAGES.map((t) => `<option value="${t}">${t}</option>`).join('')}</select></div>
                        </div>
                        <div id="md-list" style="max-height:22rem;overflow:auto;margin:0.75rem 0;" role="group" aria-label="Outlets"></div>
                        <button id="md-select" class="btn btn-outline" type="button">Select all shown</button>
                        <button id="md-add" class="btn btn-primary" type="button">Add selected to my list</button>
                        <span id="md-msg" class="text-secondary" role="status" aria-live="polite" style="margin-left:0.5rem;"></span>
                    </div>
                </div>
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>Import or export</h3></div>
                    <div class="card-body">
                        <p class="text-secondary">Import a CSV file saved from Excel or Google Sheets. The first row must name the columns: <strong>name</strong> (required), outlet, email, beat, notes. You will see a preview before anything is added. People already in your list are skipped.</p>
                        <div class="form-control"><label for="ct-file">CSV file</label><input id="ct-file" type="file" accept=".csv,.txt,text/csv" class="input input-bordered w-full" /></div>
                        <button id="ct-export" class="btn btn-outline" ${contacts.length ? '' : 'disabled'}>Export list as CSV</button>
                        <div id="ct-import-out" aria-live="polite" style="margin-top:1rem;"></div>
                    </div>
                </div>
                <div class="card"><div class="card-body pb-0"><h3>Contacts (${contacts.length} of ${max})</h3></div>
                    <div class="card-body" style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Contact</th><th>Beat</th><th>Email</th><th>Source</th><th>Pitches</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
                </div>`;
            {
                const known = new Set<string>(contacts.flatMap((c: any) => [String(c.outlet || '').toLowerCase(), String(c.name || '').toLowerCase()]));
                const inList = (name: string) => known.has(name.toLowerCase()) || known.has((name + ' newsroom').toLowerCase());
                const picked = new Set<number>();
                const listEl = document.getElementById('md-list')!, msgEl = document.getElementById('md-msg')!;
                const shown = () => filterDirectory(MEDIA_DIRECTORY, (document.getElementById('md-q') as HTMLInputElement).value, (document.getElementById('md-type') as HTMLSelectElement).value, (document.getElementById('md-lang') as HTMLSelectElement).value);
                const draw = () => {
                    const rowsHtml = shown().map((x) => {
                        const i = MEDIA_DIRECTORY.indexOf(x), have = inList(x.name);
                        return `<li><label style="display:flex;gap:0.6rem;align-items:flex-start;padding:0.3rem 0;"><input type="checkbox" data-md="${i}" ${have ? 'disabled' : ''} ${picked.has(i) ? 'checked' : ''} /><span><strong>${escapeHtml(x.name)}</strong>${have ? ' <span class="badge badge-ghost">In your list</span>' : ''}<br><span class="text-secondary">${escapeHtml(x.type)}, ${escapeHtml(x.language)}${x.site ? ', ' + escapeHtml(x.site) : ''}</span></span></label></li>`;
                    }).join('');
                    listEl.innerHTML = rowsHtml ? `<ul style="list-style:none;margin:0;padding:0;">${rowsHtml}</ul>` : '<p class="text-secondary">No outlet matches those filters.</p>';
                    msgEl.textContent = picked.size ? `${picked.size} selected` : '';
                };
                ['md-q', 'md-type', 'md-lang'].forEach((id) => document.getElementById(id)?.addEventListener('input', draw));
                listEl.addEventListener('change', (e) => {
                    const t = e.target as HTMLInputElement;
                    if (t.dataset.md === undefined) return;
                    const i = Number(t.dataset.md);
                    if (t.checked) picked.add(i); else picked.delete(i);
                    msgEl.textContent = picked.size ? `${picked.size} selected` : '';
                });
                document.getElementById('md-select')?.addEventListener('click', () => { shown().forEach((x) => { if (!inList(x.name)) picked.add(MEDIA_DIRECTORY.indexOf(x)); }); draw(); });
                document.getElementById('md-add')?.addEventListener('click', async (e) => {
                    const btn = e.currentTarget as HTMLButtonElement;
                    if (!picked.size) { msgEl.textContent = 'Select at least one outlet.'; return; }
                    btn.disabled = true;
                    try {
                        const csv = directoryCsv([...picked].sort((a, b) => a - b).map((i) => MEDIA_DIRECTORY[i]));
                        const r = await readApiJson(await apiFetch('/api/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv, dryRun: false }) }));
                        if (r.error) throw new Error(r.error);
                        showToast(`Added ${r.added} outlet${r.added === 1 ? '' : 's'} to your media list.`);
                        renderOutreachContactsView();
                    } catch (err: any) { msgEl.textContent = err.message || 'Could not add the outlets.'; btn.disabled = false; }
                });
                draw();
            }
            setupContactFinder();
            document.getElementById('ct-add')?.addEventListener('click', async () => {
                const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
                const res = await apiFetch('/api/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: v('ct-name'), outlet: v('ct-outlet'), beat: v('ct-beat'), email: v('ct-email'), notes: v('ct-notes'),
                        sourceNote: v('ct-source'), sourceUrl: v('ct-source-url'), languages: v('ct-langs'), location: v('ct-loc'), verified: (document.getElementById('ct-checked') as HTMLInputElement).checked }) });
                const body = await readApiJson(res);
                if (body.error) { document.getElementById('ct-msg')!.textContent = body.error; return; }
                renderOutreachContactsView();
            });
            container.querySelectorAll('[data-delete-contact]').forEach(btn => btn.addEventListener('click', () => {
                showConfirmationModal('Delete this contact? Their pitches stay in the tracker without a contact.', async () => {
                    await apiFetch(`/api/contacts?id=${encodeURIComponent((btn as HTMLElement).dataset.deleteContact || '')}`, { method: 'DELETE' });
                    renderOutreachContactsView();
                });
            }));
            container.querySelectorAll('[data-verify-contact]').forEach(btn => btn.addEventListener('click', async () => {
                const out = await readApiJson(await apiFetch(`/api/contacts?id=${encodeURIComponent((btn as HTMLElement).dataset.verifyContact || '')}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ verify: true }) }));
                if (out.error) { showToast(out.error, 'error'); return; }
                showToast('Marked as checked today.');
                renderOutreachContactsView();
            }));
            container.querySelectorAll('[data-edit-contact]').forEach(btn => btn.addEventListener('click', () => {
                editingContactId = (btn as HTMLElement).dataset.editContact || null;
                renderOutreachContactsView();
            }));
            container.querySelectorAll('[data-cancel-edit]').forEach(btn => btn.addEventListener('click', () => {
                editingContactId = null;
                renderOutreachContactsView();
            }));
            container.querySelectorAll('[data-save-contact]').forEach(btn => btn.addEventListener('click', async () => {
                const row = (btn as HTMLElement).closest('tr')!;
                const val = (k: string) => row.querySelector<HTMLInputElement>(`[data-edit="${k}"]`)!.value;
                const res = await apiFetch(`/api/contacts?id=${encodeURIComponent((btn as HTMLElement).dataset.saveContact || '')}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: val('name'), outlet: val('outlet'), beat: val('beat'), email: val('email'), notes: val('notes'),
                        sourceNote: val('sourceNote'), sourceUrl: val('sourceUrl'), languages: val('languages'), location: val('location'), doNotContact: row.querySelector<HTMLInputElement>('[data-edit-dnc]')!.checked }) });
                const out = await readApiJson(res);
                if (out.error) { row.querySelector('[data-edit-msg]')!.textContent = out.error; return; }
                editingContactId = null;
                showToast('Contact saved.');
                renderOutreachContactsView();
            }));
            document.getElementById('ct-export')?.addEventListener('click', () => downloadContactsCsv(contacts));

            // CSV import: choose a file, see exactly what would happen, then confirm.
            const out = document.getElementById('ct-import-out')!;
            let csvText = '';
            const showPreview = (p: any) => {
                const sk = p.skipped, skippedTotal = sk.invalid + sk.duplicate + sk.overLimit;
                const recognised = Object.entries(p.columns).map(([k, label]) => `${escapeHtml(String(label))} → ${escapeHtml(k === 'first' ? 'first name' : k === 'last' ? 'last name' : k)}`).join(', ');
                const body = p.rows.map((r: any) => `<tr><td>${r.row}</td><td>${r.status === 'add' ? 'Add' : 'Skip'}</td>
                    <td>${escapeHtml(r.name || '—')}<div class="text-secondary">${escapeHtml([r.outlet, r.email].filter(Boolean).join(' · '))}</div></td>
                    <td>${escapeHtml(r.reason || '')}</td></tr>`).join('');
                out.innerHTML = `
                    <p><strong>${p.willAdd}</strong> of ${p.total} rows will be added${skippedTotal ? `; ${skippedTotal} skipped (${sk.invalid} invalid, ${sk.duplicate} already in your list, ${sk.overLimit} over the limit)` : ''}.</p>
                    <p class="text-secondary">Columns used: ${recognised}.${p.ignoredColumns.length ? ` Ignored: ${p.ignoredColumns.map((x: string) => escapeHtml(x)).join(', ')}.` : ''}</p>
                    <div style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Row</th><th>Result</th><th>Contact</th><th>Why</th></tr></thead><tbody>${body}</tbody></table></div>
                    ${p.total > p.rows.length ? `<p class="text-secondary">Showing the first ${p.rows.length} rows.</p>` : ''}
                    <button id="ct-import-go" class="btn btn-primary" ${p.willAdd ? '' : 'disabled'}>Import ${p.willAdd} contact${p.willAdd === 1 ? '' : 's'}</button>
                    <button id="ct-import-cancel" class="btn btn-outline">Cancel</button>
                    <span id="ct-import-msg" class="error-message" role="alert"></span>`;
                document.getElementById('ct-import-cancel')?.addEventListener('click', () => {
                    out.innerHTML = '';
                    csvText = '';
                    (document.getElementById('ct-file') as HTMLInputElement).value = '';
                });
                document.getElementById('ct-import-go')?.addEventListener('click', async () => {
                    const go = document.getElementById('ct-import-go') as HTMLButtonElement;
                    go.disabled = true;
                    const res = await apiFetch('/api/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: csvText, dryRun: false }) });
                    const r = await readApiJson(res);
                    if (r.error) { document.getElementById('ct-import-msg')!.textContent = r.error; go.disabled = false; return; }
                    showToast(`Added ${r.added} contact${r.added === 1 ? '' : 's'}.`);
                    renderOutreachContactsView();
                });
            };
            document.getElementById('ct-file')?.addEventListener('change', async (ev) => {
                const file = (ev.target as HTMLInputElement).files?.[0];
                if (!file) return;
                if (file.size > 500 * 1024) { out.innerHTML = `<p class="error-message" role="alert">That file is too large (limit about 500 KB). Split it into smaller files.</p>`; return; }
                out.innerHTML = `<div class="spinner"></div>`;
                csvText = await file.text();
                const res = await apiFetch('/api/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: csvText, dryRun: true }) });
                const p = await readApiJson(res);
                if (p.error) { out.innerHTML = `<p class="error-message" role="alert">${escapeHtml(p.error)}</p>`; return; }
                showPreview(p);
            });
        }

        let pitchView: 'board' | 'list' = 'board';
        let pitchScope: 'all' | 'client' = 'all';
        let pitchLinkingId: string | null = null; // the card that is waiting for its article link
        let pitchCampaign: string | null = null; // show one campaign's pitches only

        async function copyText(text: string) {
            try { await navigator.clipboard.writeText(text); showToast('Copied. Paste it into your email.'); }
            catch { showToast('Could not copy. Select the text and copy it yourself.', 'error'); }
        }

        async function renderOutreachPitchesView(quiet = false) {
            const container = document.getElementById('outreach-pitches-view');
            if (!container) return;
            if (!quiet) container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading pitches…</p></div>`;
            let body: any, contacts: any[];
            try {
                const [pr, cr] = await Promise.all([apiFetch('/api/pitches'), apiFetch('/api/contacts')]);
                body = await readApiJson(pr);
                if (body.error) throw new Error(body.error);
                if (!Array.isArray(body.pitches)) throw new Error('The pitch list came back incomplete. Try again in a moment.');
                contacts = (await readApiJson(cr)).contacts || [];
            } catch (e: any) {
                container.innerHTML = stateError('load pitches', e);
            document.getElementById('state-retry')?.addEventListener('click', () => renderOutreachPitchesView());
                return;
            }
            const scroller = document.getElementById('main-content');
            const keep = quiet && scroller ? scroller.scrollTop : null;
            body.pitches = Array.isArray(body.pitches) ? body.pitches : [];
            paintPitches(container, body, contacts);
            if (keep !== null && scroller) scroller.scrollTop = keep;
        }

        function paintPitches(container: HTMLElement, body: any, contacts: any[]) {
            const nowSec = Math.floor(Date.now() / 1000);
            const scoped = pitchScope === 'client' && !!appState.currentClientId;
            const inScope: any[] = scoped ? body.pitches.filter((p: any) => p.clientId === appState.currentClientId) : body.pitches;
            const campaigns = engageCampaigns(inScope, nowSec);
            if (pitchCampaign && !campaigns.some((c) => engageCampaignKey(c.name) === engageCampaignKey(pitchCampaign))) pitchCampaign = null; // that campaign has no pitches here
            const pitches: any[] = pitchCampaign ? inScope.filter((p: any) => engageCampaignKey(p.campaign) === engageCampaignKey(pitchCampaign)) : inScope;
            const counts: { [k: string]: number } = {};
            if (scoped || pitchCampaign) pitches.forEach((p: any) => { counts[p.status] = (counts[p.status] || 0) + 1; });
            const f = engageFunnel(scoped || pitchCampaign ? counts : body.summary.byStatus);
            const cols = engageBoardColumns(pitches, nowSec);
            const attention = engageAttention(pitches, nowSec);
            const dueCount = pitches.filter((p: any) => p.status === 'Sent' && p.followupAt && p.followupAt <= nowSec).length;
            const kpi = (label: string, value: string, sub: string) => `<div class="card kpi"><div class="kpi__label">${label}</div><div class="kpi__value">${value}</div><div class="kpi__sub">${sub}</div></div>`;
            const pct = (v: number | null) => v === null ? '—' : `${v}%`;
            const clientName = (id: string | null) => (appState.clients.find(c => c.id === id) || { name: '' }).name;
            const statusOptions = (cur: string, all = false) => body.statuses.filter((x: string) => all || x !== 'Covered' || cur === 'Covered')
                .map((x: string) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${x}</option>`).join('');

            // --- the funnel: how far pitches get ---
            const top = Math.max(f.drafted, f.sent, 1);
            const frow = (label: string, n: number, note = '') => `<div class="pfun__row"><span class="pfun__label">${label}</span><span class="pfun__track"><i style="width:${Math.max(n ? 3 : 0, Math.round((n / top) * 100))}%"></i></span><b>${n}</b><span class="text-secondary pfun__note">${note}</span></div>`;
            const funnelHtml = `<div class="card" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>Where pitches get to</h3></div><div class="card-body pfun">
                ${frow('Drafted', f.drafted, 'not sent yet')}${frow('Sent', f.sent, 'went out')}${frow('Replied', f.replied, f.repliedRate === null ? '' : `${f.repliedRate}% of sent`)}${frow('Covered', f.covered, f.coveredRate === null ? '' : `${f.coveredRate}% of sent`)}</div></div>`;

            // --- who needs a person today ---
            const attHtml = attention.length ? attention.map((a) => {
                const p = a.pitch as any, id = escapeHtml(p.id);
                const actions = a.kind === 'followup'
                    ? `<button class="btn btn-outline" data-copy-followup="${id}">Copy follow-up email</button><button class="btn btn-outline" data-snooze="${id}">Followed up, check again in 3 days</button><button class="btn btn-outline" data-set-status="${id}" data-to="Replied">They replied</button>`
                    : a.kind === 'awaiting-link'
                        ? `<button class="btn btn-outline" data-link-card="${id}">Link the article</button>`
                        : `<button class="btn btn-outline" data-copy-pitch="${id}">Copy pitch email</button><button class="btn btn-primary" data-set-status="${id}" data-to="Sent">Mark as sent</button>`;
                return `<li class="patt patt--${a.kind}"><div class="patt__text"><strong>${escapeHtml(p.subject)}</strong><div class="text-secondary">${escapeHtml([a.label, p.contactName, p.clientName].filter(Boolean).join(' · '))}</div></div><div class="patt__actions">${actions}</div></li>`;
            }).join('') : '<li class="text-secondary patt--none">Nothing is waiting. Follow-ups that fall due and drafts left unsent will show up here.</li>';
            const attentionHtml = `<div class="card" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>Needs attention today${attention.length ? ` (${attention.length})` : ''}</h3></div><div class="card-body"><ul class="patt-list">${attHtml}</ul></div></div>`;

            // --- the board ---
            const cardHtml = (c: any) => {
                const p = c.pitch, id = escapeHtml(p.id), next = engageNextStatus(p.status);
                const linking = pitchLinkingId === p.id;
                const meta = [p.contactName ? `${escapeHtml(p.contactName)}${p.contactOutlet ? ' · ' + escapeHtml(p.contactOutlet) : ''}` : 'No contact', p.clientName ? escapeHtml(p.clientName) : '', !pitchCampaign && p.campaign ? escapeHtml(p.campaign) : ''].filter(Boolean).join(' · ');
                const age = p.status === 'Drafted' ? `drafted ${c.daysIn}d ago` : p.status === 'Covered' ? '' : `${c.daysIn}d since sent`;
                return `<article class="pcard${c.due ? ' pcard--due' : ''}" draggable="true" data-card="${id}">
                    <strong class="pcard__title">${escapeHtml(p.subject)}</strong>
                    <div class="text-secondary pcard__meta">${meta}</div>
                    <div class="pcard__chips">${age ? `<span class="pchip">${age}</span>` : ''}${c.due ? '<span class="pchip pchip--due">Follow-up due</span>' : p.status === 'Sent' && p.followupAt ? `<span class="pchip">follow up ${fmtDay(p.followupAt)}</span>` : ''}${p.coverageUrl ? `<a class="pchip pchip--ok" href="${escapeHtml(p.coverageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.coverageSentiment || 'Article')}${p.coverageSource ? ' · ' + escapeHtml(p.coverageSource) : ''}</a>` : ''}</div>
                    ${linking ? `<div class="pcard__link"><input class="input input-bordered w-full" data-cov-input="${id}" placeholder="Paste the article link" aria-label="Published article link" /><button class="btn btn-primary" data-cov-save="${id}">Save</button><button class="btn btn-outline" data-cov-cancel>Cancel</button></div>` : `<div class="pcard__actions">
                        ${next ? `<button class="btn btn-outline" data-next="${id}" data-to="${next}">${next === 'Covered' ? 'Link article' : 'Move to ' + next}</button>` : ''}
                        ${p.status === 'Sent' ? `<button class="btn btn-outline" data-copy-followup="${id}">Follow-up email</button>` : p.status === 'Drafted' ? `<button class="btn btn-outline" data-copy-pitch="${id}">Pitch email</button>` : ''}
                        <select class="select select-bordered w-full" data-move="${id}" aria-label="Move this pitch to">${statusOptions(p.status, true)}</select>
                    </div>`}
                </article>`;
            };
            const boardHtml = `<div class="pboard">${(body.statuses as string[]).map((st) => `<section class="pcol" aria-label="${st}"><header class="pcol__head"><span class="trend-badge trend-badge--${PITCH_TONE[st] || 'stable'}">${st}</span><b>${cols[st as keyof typeof cols].length}</b></header>
                <div class="pcol__body" data-drop="${st}">${cols[st as keyof typeof cols].map(cardHtml).join('') || '<div class="pcol__empty text-secondary">Drop a pitch here</div>'}</div></section>`).join('')}</div>`;

            // --- the list (same data, as a table) ---
            const rows = pitches.map((p: any) => {
                const due = p.status === 'Sent' && p.followupAt && p.followupAt <= nowSec;
                const coverage = p.coverageUrl
                    ? `<a href="${escapeHtml(p.coverageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.coverageTitle || 'View article')}</a>
                       <div class="text-secondary">${escapeHtml([p.coverageSource, p.coverageSentiment].filter(Boolean).join(' · ') || 'Not in the collected feed')}</div>`
                    : `<input class="input input-bordered w-full" data-cov-input="${escapeHtml(p.id)}" placeholder="Paste article link" aria-label="Published article link" />
                       <button class="btn btn-outline" data-cov-save="${escapeHtml(p.id)}">Link</button>`;
                return `<tr>
                    <td><strong>${escapeHtml(p.subject)}</strong><div class="text-secondary">${escapeHtml([p.campaign, p.contactName ? `${p.contactName}${p.contactOutlet ? ' · ' + p.contactOutlet : ''}` : 'No contact'].filter(Boolean).join(' · '))}</div>
                        <select class="select select-bordered w-full" data-pitch-client="${escapeHtml(p.id)}" aria-label="Client for this pitch" style="margin-top:0.25rem;"><option value="">No client</option>${appState.clients.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === p.clientId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></td>
                    <td><select class="select select-bordered w-full" data-status="${escapeHtml(p.id)}" aria-label="Status">${statusOptions(p.status)}</select>
                        <span class="trend-badge trend-badge--${PITCH_TONE[p.status] || 'stable'}">${escapeHtml(p.status)}</span></td>
                    <td><input type="date" class="input input-bordered w-full" data-followup="${escapeHtml(p.id)}" value="${dayInput(p.followupAt)}" aria-label="Follow-up date" />${due ? '<div class="error-message">Follow-up due</div>' : ''}</td>
                    <td>${coverage}</td>
                    <td><button class="btn btn-outline" data-delete-pitch="${escapeHtml(p.id)}">Delete</button></td>
                </tr>`;
            }).join('') || `<tr><td colspan="5" class="text-secondary">No pitches yet. Log one above, then link the article when it is published.</td></tr>`;
            const listHtml = `<div class="card"><div class="card-body pb-0"><h3>Pitches (${pitches.length})</h3></div>
                <div class="card-body" style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Pitch</th><th>Status</th><th>Follow-up</th><th>Coverage</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;

            // --- campaigns: progress for each, and a filter ---
            const seg = (n: number, tot: number, cls: string) => n ? `<i class="cseg cseg--${cls}" style="width:${(n / tot) * 100}%"></i>` : '';
            const campaignsHtml = campaigns.length ? `<div class="card" style="margin-bottom:1.5rem;"><div class="card-body pb-0 card-body pb-0--row"><h3>Campaigns</h3>${pitchCampaign ? '<button type="button" class="btn btn-outline" data-campaign="">Show all pitches</button>' : ''}</div>
                <div class="card-body"><div class="cgrid">${campaigns.map((c) => {
                    const on = engageCampaignKey(c.name) === engageCampaignKey(pitchCampaign);
                    return `<button type="button" class="ccard${on ? ' ccard--on' : ''}" data-campaign="${escapeHtml(c.name)}" aria-pressed="${on}">
                        <strong>${escapeHtml(c.name)}</strong>
                        <span class="cbar" aria-hidden="true">${seg(c.byStatus.Drafted, c.total, 'draft')}${seg(c.byStatus.Sent, c.total, 'sent')}${seg(c.byStatus.Replied, c.total, 'replied')}${seg(c.byStatus.Covered, c.total, 'covered')}${seg(c.byStatus.Declined, c.total, 'declined')}</span>
                        <span class="text-secondary ccard__sub">${c.total} pitch${c.total === 1 ? '' : 'es'} · ${c.sent} sent · ${c.covered} covered${c.coveredRate === null ? '' : ` (${c.coveredRate}%)`}${c.due ? ` · <span class="ccard__due">${c.due} follow-up${c.due === 1 ? '' : 's'} due</span>` : ''}</span>
                    </button>`;
                }).join('')}</div></div></div>` : '';

            const prefilled = !!pitchSubjectPrefill;
            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Pitch Board</h2>
                    <p class="text-secondary">Move each pitch from draft to coverage, follow up on time, and link the published article. Linked articles show their source and sentiment, and the figures feed the Measure report.</p>
                </div></div>
                <div class="kpi-grid">
                    ${kpi('Pitches sent', String(f.sent), `${f.drafted} still in draft`)}
                    ${kpi('Reply rate', pct(f.repliedRate), 'replied or covered')}
                    ${kpi('Coverage rate', pct(f.coveredRate), `${f.covered} pitches led to coverage`)}
                    ${kpi('Follow-ups due', String(dueCount), dueCount ? 'sent pitches past their follow-up date' : 'nothing overdue')}
                </div>
                <div style="margin-top:1.5rem;">${attentionHtml}</div>
                ${funnelHtml}
                ${campaignsHtml}
                <details class="card pnew" id="pt-new" ${prefilled ? 'open' : ''} style="margin-bottom:1.5rem;">
                    <summary class="card-body pb-0"><h3>Log a pitch</h3></summary>
                    <div class="card-body">
                        <div class="form-control"><label for="pt-subject">Subject</label><input id="pt-subject" class="input input-bordered w-full" maxlength="200" placeholder="e.g. Exclusive: new SME financing report" /></div>
                        <div id="pt-suggest" class="psuggest" aria-live="polite"></div>
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="pt-contact">Contact</label><select id="pt-contact" class="select select-bordered w-full"><option value="">None</option>${contacts.map((c: any) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${c.outlet ? ' · ' + escapeHtml(c.outlet) : ''}</option>`).join('')}</select></div>
                            <div class="form-control"><label for="pt-campaign">Campaign (optional)</label><input id="pt-campaign" class="input input-bordered w-full" maxlength="120" value="${escapeHtml(pitchCampaign || '')}" /></div>
                            <div class="form-control"><label for="pt-client">Client</label><select id="pt-client" class="select select-bordered w-full"><option value="">None</option>${appState.clients.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === appState.currentClientId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></div>
                            <div class="form-control"><label for="pt-status">Status</label><select id="pt-status" class="select select-bordered w-full">${['Drafted', 'Sent', 'Replied', 'Declined'].map(x => `<option>${x}</option>`).join('')}</select></div>
                            <div class="form-control"><label for="pt-followup">Follow up on</label><input id="pt-followup" type="date" class="input input-bordered w-full" /></div>
                        </div>
                        <div class="form-control"><label for="pt-draft">Email to send (edit it, then copy)</label><textarea id="pt-draft" class="input input-bordered w-full" rows="9"></textarea></div>
                        <button id="pt-copy" class="btn btn-outline" type="button">Copy email</button>
                        <button id="pt-add" class="btn btn-primary">Add pitch</button> <span id="pt-msg" class="error-message" role="alert"></span>
                    </div>
                </details>
                <div class="ptoolbar">
                    <div class="segment-tabs" role="group" aria-label="Show pitches as">
                        <button type="button" class="segment-tab ${pitchView === 'board' ? 'active' : ''}" data-pview="board" aria-pressed="${pitchView === 'board'}">Board</button>
                        <button type="button" class="segment-tab ${pitchView === 'list' ? 'active' : ''}" data-pview="list" aria-pressed="${pitchView === 'list'}">List</button>
                    </div>
                    ${appState.currentClientId ? `<div class="segment-tabs" role="group" aria-label="Whose pitches">
                        <button type="button" class="segment-tab ${!scoped ? 'active' : ''}" data-pscope="all" aria-pressed="${!scoped}">All clients</button>
                        <button type="button" class="segment-tab ${scoped ? 'active' : ''}" data-pscope="client" aria-pressed="${scoped}">${escapeHtml(clientName(appState.currentClientId) || 'This client')}</button>
                    </div>` : ''}
                </div>
                ${pitchView === 'board' ? boardHtml : listHtml}`;

            // Arriving from a headline's "Draft a pitch": seed the subject and bring the form into view.
            const subjectEl = document.getElementById('pt-subject') as HTMLInputElement;
            if (pitchSubjectPrefill) {
                subjectEl.value = pitchSubjectPrefill.slice(0, 200);
                subjectEl.scrollIntoView({ block: 'center' });
                subjectEl.focus();
                pitchSubjectPrefill = null;
            }

            const byId = (id: string) => body.pitches.find((p: any) => p.id === id);
            const patch = async (id: string, payload: any) => {
                const res = await apiFetch(`/api/pitches?id=${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                const out = await readApiJson(res);
                if (out.error) { showToast(out.error, 'error'); return false; }
                return true;
            };
            const reload = () => renderOutreachPitchesView(true);
            const movePitch = async (id: string, to: string) => {
                const p = byId(id);
                if (!p || p.status === to) return;
                if (to === 'Covered') { pitchLinkingId = id; paintPitches(container, body, contacts); container.querySelector<HTMLInputElement>(`[data-cov-input="${id}"]`)?.focus(); return; }
                const payload: any = { status: to };
                if (to === 'Sent' && !p.followupAt) payload.followupDate = engageDefaultFollowup(Math.floor(Date.now() / 1000));
                if (await patch(id, payload)) { showToast(`Moved to ${to}.`); reload(); }
            };

            // the form: who to pitch, and the email to send
            const draft = document.getElementById('pt-draft') as HTMLTextAreaElement;
            const contactSel = document.getElementById('pt-contact') as HTMLSelectElement;
            const clientSel = document.getElementById('pt-client') as HTMLSelectElement;
            let draftEdited = false;
            const lastPitched: { [k: string]: number } = {};
            body.pitches.forEach((p: any) => { if (p.contactId) lastPitched[p.contactId] = Math.max(lastPitched[p.contactId] || 0, p.sentAt || p.createdAt || 0); });
            const refreshDraft = () => {
                if (draftEdited) return;
                const c = contacts.find((x: any) => x.id === contactSel.value);
                draft.value = subjectEl.value.trim() ? engagePitchEmail({ subject: subjectEl.value.trim(), contactName: c ? c.name : null, clientName: clientName(clientSel.value) || null }) : '';
            };
            const suggest = () => {
                const box = document.getElementById('pt-suggest')!;
                const list = engageSuggest(subjectEl.value, contacts.map((c: any) => ({ ...c, lastPitchedAt: lastPitched[c.id] || null })), Math.floor(Date.now() / 1000));
                box.innerHTML = list.length ? `<span class="text-secondary">Who to pitch:</span> ` + list.map((s) => `<button type="button" class="psuggest__chip" data-pick="${escapeHtml(s.contact.id)}"><strong>${escapeHtml(s.contact.name)}</strong>${s.contact.outlet ? ' · ' + escapeHtml(s.contact.outlet) : ''}<span class="text-secondary"> ${escapeHtml(s.reasons.join(', '))}</span></button>`).join('')
                    : (subjectEl.value.trim().length > 8 && contacts.length ? '<span class="text-secondary">No one on your media list covers this beat. Add the beat to a contact to see suggestions.</span>' : '');
                box.querySelectorAll<HTMLElement>('[data-pick]').forEach((b) => b.addEventListener('click', () => { contactSel.value = b.dataset.pick || ''; refreshDraft(); }));
            };
            subjectEl.addEventListener('input', () => { suggest(); refreshDraft(); });
            contactSel.addEventListener('change', refreshDraft);
            clientSel.addEventListener('change', refreshDraft);
            draft.addEventListener('input', () => { draftEdited = true; });
            if (subjectEl.value) { suggest(); refreshDraft(); }
            document.getElementById('pt-copy')?.addEventListener('click', () => copyText(draft.value));

            document.getElementById('pt-add')?.addEventListener('click', async () => {
                const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
                const status = v('pt-status');
                const followup = v('pt-followup') || (status === 'Sent' ? engageDefaultFollowup(nowSec) : '');
                const res = await apiFetch('/api/pitches', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ subject: v('pt-subject'), contactId: v('pt-contact'), campaign: v('pt-campaign'), clientId: v('pt-client') || null, status, followupDate: followup }) });
                const out = await res.json();
                if (out.error) { document.getElementById('pt-msg')!.textContent = out.error; return; }
                showToast('Pitch added.');
                reload();
            });

            // board and attention actions
            container.querySelectorAll<HTMLElement>('[data-pview]').forEach((b) => b.addEventListener('click', () => { pitchView = (b.dataset.pview as 'board' | 'list'); paintPitches(container, body, contacts); }));
            container.querySelectorAll<HTMLElement>('[data-pscope]').forEach((b) => b.addEventListener('click', () => { pitchScope = (b.dataset.pscope as 'all' | 'client'); paintPitches(container, body, contacts); }));
            container.querySelectorAll<HTMLElement>('[data-campaign]').forEach((b) => b.addEventListener('click', () => {
                const name = b.dataset.campaign || '';
                pitchCampaign = !name || engageCampaignKey(name) === engageCampaignKey(pitchCampaign) ? null : name; // click again to clear
                paintPitches(container, body, contacts);
            }));
            container.querySelectorAll<HTMLElement>('[data-next]').forEach((b) => b.addEventListener('click', () => movePitch(b.dataset.next!, b.dataset.to!)));
            container.querySelectorAll<HTMLSelectElement>('[data-move]').forEach((el) => el.addEventListener('change', () => movePitch(el.dataset.move!, el.value)));
            container.querySelectorAll<HTMLElement>('[data-set-status]').forEach((b) => b.addEventListener('click', () => movePitch(b.dataset.setStatus!, b.dataset.to!)));
            container.querySelectorAll<HTMLElement>('[data-link-card]').forEach((b) => b.addEventListener('click', () => { pitchView = 'board'; pitchLinkingId = b.dataset.linkCard!; paintPitches(container, body, contacts); container.querySelector<HTMLInputElement>(`[data-cov-input="${pitchLinkingId}"]`)?.focus(); }));
            container.querySelectorAll<HTMLElement>('[data-cov-cancel]').forEach((b) => b.addEventListener('click', () => { pitchLinkingId = null; paintPitches(container, body, contacts); }));
            container.querySelectorAll<HTMLElement>('[data-copy-followup]').forEach((b) => b.addEventListener('click', () => { const p = byId(b.dataset.copyFollowup!); if (p) copyText(engageFollowUpEmail(p)); }));
            container.querySelectorAll<HTMLElement>('[data-copy-pitch]').forEach((b) => b.addEventListener('click', () => { const p = byId(b.dataset.copyPitch!); if (p) copyText(engagePitchEmail({ subject: p.subject, contactName: p.contactName, clientName: p.clientName })); }));
            container.querySelectorAll<HTMLElement>('[data-snooze]').forEach((b) => b.addEventListener('click', async () => { if (await patch(b.dataset.snooze!, { followupDate: engageDefaultFollowup(nowSec) })) { showToast('Next follow-up in 3 days.'); reload(); } }));

            // drag a card to another column
            container.querySelectorAll<HTMLElement>('[data-card]').forEach((card) => {
                card.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/plain', card.dataset.card || ''); card.classList.add('is-dragging'); });
                card.addEventListener('dragend', () => card.classList.remove('is-dragging'));
            });
            container.querySelectorAll<HTMLElement>('[data-drop]').forEach((zone) => {
                zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
                zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
                zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('is-over'); const id = e.dataTransfer?.getData('text/plain'); if (id) movePitch(id, zone.dataset.drop!); });
            });

            // list view controls
            container.querySelectorAll<HTMLSelectElement>('[data-status]').forEach(el => el.addEventListener('change', async () => {
                if (await patch(el.dataset.status!, { status: el.value })) reload();
            }));
            container.querySelectorAll<HTMLSelectElement>('[data-pitch-client]').forEach(el => el.addEventListener('change', async () => {
                if (await patch(el.dataset.pitchClient!, { clientId: el.value || null })) showToast('Client updated.');
            }));
            container.querySelectorAll<HTMLInputElement>('[data-followup]').forEach(el => el.addEventListener('change', async () => {
                if (await patch(el.dataset.followup!, { followupDate: el.value })) reload();
            }));
            container.querySelectorAll('[data-cov-save]').forEach(btn => btn.addEventListener('click', async () => {
                const id = (btn as HTMLElement).dataset.covSave!;
                const input = container.querySelector<HTMLInputElement>(`[data-cov-input="${id}"]`);
                if (input && await patch(id, { coverageUrl: input.value })) { pitchLinkingId = null; showToast('Article linked. Pitch marked as covered.'); reload(); }
            }));
            container.querySelectorAll('[data-delete-pitch]').forEach(btn => btn.addEventListener('click', () => {
                showConfirmationModal('Delete this pitch?', async () => {
                    await apiFetch(`/api/pitches?id=${encodeURIComponent((btn as HTMLElement).dataset.deletePitch || '')}`, { method: 'DELETE' });
                    reload();
                });
            }));
        }

        // --- TEAM: members, invitations and one-time reset links (owners manage; members can see who is on the team) ---
        let teamLinkBox: { title: string; note: string; link: string } | null = null; // a one-time link shown to the owner after it is created

        const fmtWhen = (ts: number) => new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        
// Bot check on sign-up (Cloudflare Turnstile). Only shown when the server has the keys set; otherwise nothing changes.
let turnstileWidgetId: string | null = null;
// A token works once, so after a failed attempt the person gets a fresh one.
function resetTurnstile() { try { if (turnstileWidgetId !== null) (window as any).turnstile?.reset(turnstileWidgetId); } catch { /* the widget is gone */ } }
async function loadTurnstile() {
    try {
        const cfg = await (await fetch('/api/auth/config')).json();
        const box = document.getElementById('auth-turnstile');
        if (!cfg.turnstileSiteKey || !box) return;
        if (!(window as any).turnstile) {
            await new Promise<void>((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
                s.async = true; s.onload = () => resolve(); s.onerror = () => reject(new Error('turnstile script'));
                document.head.appendChild(s);
            });
        }
        box.hidden = false;
        turnstileWidgetId = (window as any).turnstile.render(box, { sitekey: cfg.turnstileSiteKey });
    } catch (e) { console.error('bot check could not load', e); }
}
const AUDIT_LABELS: { [k: string]: string } = {
            'login.success': 'Signed in', 'login.failed': 'Failed sign-in attempt', 'account.created': 'Account created', 'password.reset': 'Password reset',
            'session.revoked': 'Signed out', 'team.invite': 'Invited', 'team.invite_cancelled': 'Cancelled an invitation', 'team.joined': 'Joined the team',
            'team.remove': 'Removed from the team', 'team.reset_link': 'Created a password reset link for', 'client.delete': 'Deleted client', 'client.update': 'Changed settings for client',
            'contacts.import': 'Imported contacts', 'history.load': 'Loaded history for', 'news.pull': 'Pulled the latest news', 'admin.login': 'Admin sign-in', 'trial.created': 'Created trial links', 'newsroom.publish': 'Published a newsroom release', 'newsroom.unpublish': 'Unpublished a newsroom release', 'newsroom.delete': 'Deleted a newsroom release', 'campaign.delete': 'Deleted a campaign', 'approval.requested': 'Asked for approval', 'approval.approved': 'Approved a step', 'approval.changes_requested': 'Asked for changes', 'approval.rejected': 'Rejected an approval request', 'approval.cancelled': 'Cancelled an approval request', 'report.shared': 'Shared a report with a client', 'report.share_revoked': 'Revoked a client report link', 'newsroom.settings': 'Changed the newsroom settings', 'trial.started': 'Trial started', 'trial.extended': 'Extended a trial', 'trial.activated': 'Made a trial permanent', 'trial.link_cancelled': 'Cancelled a trial link', 'wa.connect': 'Connected WhatsApp for', 'wa.activate': 'WhatsApp number confirmed', 'wa.ingest': 'WhatsApp messages stored', 'wa.coverage': 'Changed WhatsApp coverage', 'wa.disconnect': 'Disconnected WhatsApp', 'wa.rate_limited': 'WhatsApp messages dropped (rate limit)', 'risk.threshold': 'Changed the risk flag threshold',
        };

        /** Site admin only: people who asked for early access from the landing page, oldest unanswered first. They can be marked as contacted or removed. */
        async function renderAccessRequestsCard(el: HTMLElement) {
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Early-access requests</h3></div><div class="card-body">${stateLoading('Loading early-access requests…')}</div></div>`;
            let list: any[];
            try {
                const out = await readApiJson(await apiFetch('/api/waitlist'));
                if (out.error) throw new Error(out.error);
                list = out.requests;
            } catch (e: any) { el.innerHTML = `<div class="card"><div class="card-body">${stateError('load early-access requests', e)}</div></div>`; document.getElementById('state-retry')?.addEventListener('click', () => renderAccessRequestsCard(el)); return; }
            const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            const sorted = [...list].sort((a, b) => (a.contactedAt ? 1 : 0) - (b.contactedAt ? 1 : 0) || a.createdAt - b.createdAt);
            const waiting = list.filter((r) => !r.contactedAt).length;
            const rows = sorted.map((r: any) => `<tr>
                <td><strong>${escapeHtml(r.email)}</strong><div class="text-secondary">${escapeHtml(r.role)}</div></td>
                <td>${when(r.createdAt)}</td>
                <td>${r.contactedAt ? `<span class="badge badge-success">Contacted ${when(r.contactedAt)}</span>` : '<span class="badge badge-ghost">Waiting</span>'}</td>
                <td class="access-actions">${r.contactedAt ? '' : `<button class="btn btn-primary" data-access-invite="${escapeHtml(r.id)}">Send invite</button> <button class="btn btn-outline" data-access-trial="${escapeHtml(r.id)}" data-email="${escapeHtml(r.email)}">Create trial link</button> <button class="btn btn-outline" data-access-contacted="${escapeHtml(r.id)}">Mark as contacted</button> `}<button class="btn btn-outline" data-access-remove="${escapeHtml(r.id)}">Remove</button></td></tr>`).join('') || '<tr><td colspan="4" class="text-secondary">No requests yet. They appear here when someone uses Request early access on the landing page.</td></tr>';
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Early-access requests (${waiting} waiting)</h3></div><div class="card-body" style="overflow-x:auto;">
                <p class="text-secondary">People who asked for an invite. <strong>Send invite</strong> emails a personal trial link and marks the person contacted; the bulk button does the next ten still waiting. Create trial link remains for handing a link over by hand. Remove a request when the person asks for their data to be deleted.</p>
                <p><button class="btn btn-outline" data-access-invite-bulk ${waiting ? '' : 'disabled'}>Invite next 10 waiting by email</button></p>
                <table class="table table-sm"><thead><tr><th>Person</th><th>Asked</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>
            </div></div>`;
            // One click makes a trial link for this person (the default trial length, 7 days, labelled with their address) and offers to copy it or open an email with it.
            el.querySelectorAll<HTMLElement>('[data-access-trial]').forEach((b) => b.addEventListener('click', async () => {
                const email = b.dataset.email || '';
                (b as HTMLButtonElement).disabled = true;
                try {
                    const out = await readApiJson(await apiFetch('/api/trials', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: 1, label: email.slice(0, 70) }) })); // no days: the server's default trial length applies
                    if (out.error) throw new Error(out.error);
                    const link: string = out.links[0].link;
                    const subject = encodeURIComponent('Your PRVAIL early-access trial');
                    const mail = encodeURIComponent(`Hello,\n\nThank you for asking for early access to PRVAIL. Your trial link (valid for ${out.linkValidDays} days, then a ${out.days}-day trial starts when you open it):\n\n${link}\n\nAI results can be wrong; check the source before you act.\n`);
                    const cell = b.closest('td') as HTMLElement;
                    cell.innerHTML = `<div class="access-link"><input class="input" readonly value="${escapeHtml(link)}" aria-label="Trial link for ${escapeHtml(email)}"> <button class="btn btn-outline" data-access-copy>Copy</button> <a class="btn btn-outline" href="mailto:${encodeURIComponent(email)}?subject=${subject}&body=${mail}">Email it</a> <button class="btn btn-outline" data-access-contacted="${escapeHtml(b.dataset.accessTrial!)}">Mark as contacted</button></div><div class="text-secondary" style="font-size:0.78rem;">Shown once. Only a hash of the link is kept.</div>`;
                    cell.querySelector('[data-access-copy]')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); showToast('Trial link copied.'); } catch { (cell.querySelector('input') as HTMLInputElement).select(); } });
                    cell.querySelector('[data-access-contacted]')?.addEventListener('click', async (ev) => {
                        const o2 = await readApiJson(await apiFetch(`/api/waitlist?id=${encodeURIComponent((ev.currentTarget as HTMLElement).dataset.accessContacted!)}`, { method: 'PATCH' }));
                        if (o2.error) { showToast(o2.error, 'error'); return; }
                        showToast('Marked as contacted.'); renderAccessRequestsCard(el);
                    });
                } catch (e: any) { showToast(e.message || 'Could not create the link.', 'error'); (b as HTMLButtonElement).disabled = false; }
            }));
            el.querySelectorAll<HTMLElement>('[data-access-contacted]').forEach((b) => b.addEventListener('click', async () => {
                const out = await readApiJson(await apiFetch(`/api/waitlist?id=${encodeURIComponent(b.dataset.accessContacted!)}`, { method: 'PATCH' }));
                if (out.error) { showToast(out.error, 'error'); return; }
                showToast('Marked as contacted.'); renderAccessRequestsCard(el);
            }));
            el.querySelectorAll<HTMLElement>('[data-access-remove]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Remove this request? Their email address is deleted and cannot be recovered.', async () => {
                const out = await readApiJson(await apiFetch(`/api/waitlist?id=${encodeURIComponent(b.dataset.accessRemove!)}`, { method: 'DELETE' }));
                if (out.error) { showToast(out.error, 'error'); return; }
                showToast('Request removed.'); renderAccessRequestsCard(el);
            })));
            // The blast: the server creates the personal trial link, emails it, and marks contacted only if the mail went.
            const invite = async (body: any, btn: HTMLButtonElement) => {
                btn.disabled = true;
                try {
                    const out = await readApiJson(await apiFetch('/api/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
                    if (out.error) throw new Error(out.error);
                    const n = (out.sent || []).length, f = (out.failed || []).length;
                    showToast(f ? `${n} sent, ${f} failed (${out.failed[0].reason}). Nothing was marked contacted for the failures.` : `${n} invite${n === 1 ? '' : 's'} sent by email.`, f ? 'error' : undefined);
                    renderAccessRequestsCard(el);
                } catch (e: any) { showToast(e.message || 'Could not send the invite.', 'error'); btn.disabled = false; }
            };
            el.querySelectorAll<HTMLElement>('[data-access-invite]').forEach((b) => b.addEventListener('click', () => invite({ id: b.dataset.accessInvite }, b as HTMLButtonElement)));
            el.querySelector<HTMLElement>('[data-access-invite-bulk]')?.addEventListener('click', (ev) => invite({ count: 10 }, ev.currentTarget as HTMLButtonElement));
        }

        /** Site admin only: create trial links and manage the trials they started. */
        async function renderTrialsCard(el: HTMLElement, fresh?: any) {
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Trial access</h3></div><div class="card-body">${stateLoading('Loading trial access…')}</div></div>`;
            let trials: any[], defaultDays = 7;
            try {
                const out = await readApiJson(await apiFetch('/api/trials'));
                if (out.error) throw new Error(out.error);
                trials = out.trials; defaultDays = out.defaultDays;
            } catch (e: any) { el.innerHTML = `<div class="card"><div class="card-body">${stateError('load trial access', e)}</div></div>`; document.getElementById('state-retry')?.addEventListener('click', () => renderTrialsCard(el)); return; }
            const when = (ts: number | null) => ts ? new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
            const rows = trials.map((t: any) => `<tr>
                <td><strong>${escapeHtml(t.label || '(no label)')}</strong>${t.orgName ? `<div class="text-secondary">${escapeHtml(t.orgName)} · ${escapeHtml(t.ownerEmail || '')}</div>` : ''}</td>
                <td><span class="badge ${t.status === 'active' ? 'badge-success' : t.status === 'unused' ? 'badge-ghost' : 'badge-error'}">${escapeHtml(t.status)}</span></td>
                <td>${t.endsAt ? when(t.endsAt) : t.status === 'unused' ? '<span class="text-secondary">link valid until ' + when(t.linkExpiresAt) + '</span>' : '—'}</td>
                <td>${t.orgId && t.status !== 'activated' ? `<button class="btn btn-outline" data-trial-extend="${escapeHtml(t.orgId)}">+${defaultDays} days</button> <button class="btn btn-outline" data-trial-activate="${escapeHtml(t.orgId)}">Make permanent</button>` : ''}
                    ${t.status === 'unused' ? `<button class="btn btn-outline" data-trial-cancel="${escapeHtml(t.id)}">Cancel link</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="text-secondary">No trial links yet.</td></tr>';
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Trial access (${trials.length})</h3></div><div class="card-body" style="overflow-x:auto;">
                <p class="text-secondary">Each link creates one separate trial account that stops working after the chosen number of days. Trials cannot trigger news pulls or history loads. Give each person their own link.</p>
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:0.75rem;">
                    <div class="form-control"><label for="trial-count">How many links</label><input id="trial-count" type="number" min="1" max="20" value="10" class="input input-bordered w-full" /></div>
                    <div class="form-control"><label for="trial-days">Trial length (days)</label><input id="trial-days" type="number" min="1" max="30" value="${defaultDays}" class="input input-bordered w-full" /></div>
                    <div class="form-control"><label for="trial-label">Label (optional)</label><input id="trial-label" maxlength="80" class="input input-bordered w-full" placeholder="e.g. Beta tester" /></div>
                </div>
                <button id="trial-create" class="btn btn-primary">Create trial links</button> <span id="trial-msg" class="error-message" role="alert"></span>
                <div id="trial-links" style="margin-top:1rem;"></div>
                <table class="table table-sm" style="margin-top:1rem;"><thead><tr><th>Person</th><th>Status</th><th>Ends</th><th></th></tr></thead><tbody>${rows}</tbody></table>
            </div></div>`;
            const num = (id: string) => Number((document.getElementById(id) as HTMLInputElement).value);
            document.getElementById('trial-create')?.addEventListener('click', async () => {
                const msg = document.getElementById('trial-msg')!; msg.textContent = '';
                const out = await readApiJson(await apiFetch('/api/trials', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ count: num('trial-count'), days: num('trial-days'), label: (document.getElementById('trial-label') as HTMLInputElement).value }) }));
                if (out.error) { fieldError('inv-email', 'inv-msg', out.error + ' Check the email address and try again.'); return; } clearFieldError('inv-email', 'inv-msg');
                await renderTrialsCard(el, out); // redraws the list, then shows the new links once
            });
            const showLinks = (out: any) => {
                const text = out.links.map((l: any) => `${l.label}: ${l.link}`).join('\n');
                const box = document.getElementById('trial-links')!;
                box.innerHTML = `<div class="card" role="status"><div class="card-body">
                    <p><strong>${out.links.length} link${out.links.length === 1 ? '' : 's'} created.</strong> Copy them now: they cannot be shown again. Each works once and must be used within ${out.linkValidDays} days.</p>
                    <textarea id="trial-links-text" class="input input-bordered w-full" rows="${Math.min(out.links.length + 1, 12)}" readonly aria-label="Trial links">${escapeHtml(text)}</textarea>
                    <button id="trial-links-copy" class="btn btn-primary" style="margin-top:0.5rem;">Copy all</button>
                    <h4 style="margin-top:1.25rem;">Write the message for each person</h4>
                    <p class="text-secondary">Pick who it is for and where you will send it. The name, trial length and link are filled in. Send it yourself; nothing is sent from here.</p>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:0.75rem;">
                        <div class="form-control"><label for="inv-sender">Your name</label><input id="inv-sender" class="input input-bordered w-full" maxlength="60" value="${escapeHtml(String(authState.user?.name || ''))}"></div>
                        <div class="form-control"><label for="inv-audience">Who is it for</label><select id="inv-audience" class="select select-bordered w-full">${INVITE_AUDIENCES.map((a) => '<option value="' + a.id + '">' + escapeHtml(a.label) + '</option>').join('')}</select></div>
                        <div class="form-control"><label for="inv-channel">Where you will send it</label><select id="inv-channel" class="select select-bordered w-full">${INVITE_CHANNELS.map((c) => '<option value="' + c.id + '">' + escapeHtml(c.label) + '</option>').join('')}</select></div>
                    </div>
                    <div id="inv-list" style="margin-top:0.75rem;"></div></div></div>`;
                const paintInvites = () => {
                    const g = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
                    const list = document.getElementById('inv-list')!;
                    list.innerHTML = out.links.map((l: any, idx: number) => '<div style="margin-bottom:0.75rem;"><label for="inv-m' + idx + '"><strong>' + escapeHtml(l.label || 'Message ' + (idx + 1)) + '</strong></label>'
                        + '<textarea id="inv-m' + idx + '" class="input input-bordered w-full" rows="9" readonly>' + escapeHtml(buildInvite({ channel: g('inv-channel') as any, audience: g('inv-audience') as any, name: String(l.label || ''), days: out.days, link: l.link, sender: g('inv-sender') })) + '</textarea>'
                        + '<button type="button" class="btn btn-outline" data-inv-copy="' + idx + '" style="margin-top:0.25rem;">Copy message</button></div>').join('');
                    list.querySelectorAll('[data-inv-copy]').forEach((b) => b.addEventListener('click', async () => {
                        const ta = document.getElementById('inv-m' + (b as HTMLElement).dataset.invCopy) as HTMLTextAreaElement;
                        try { await navigator.clipboard.writeText(ta.value); showToast('Message copied.'); } catch { ta.select(); showToast('Press Ctrl+C to copy.'); }
                    }));
                };
                ['inv-sender', 'inv-audience', 'inv-channel'].forEach((id) => document.getElementById(id)?.addEventListener('input', paintInvites));
                paintInvites();
                document.getElementById('trial-links-copy')?.addEventListener('click', async () => {
                    const ta = document.getElementById('trial-links-text') as HTMLTextAreaElement;
                    try { await navigator.clipboard.writeText(ta.value); showToast('Links copied.'); } catch { ta.select(); showToast('Press Ctrl+C to copy.'); }
                });
            };
            if (fresh) showLinks(fresh);
            const patch = async (orgId: string, body: any, done: string) => {
                const out = await readApiJson(await apiFetch(`/api/trials?orgId=${encodeURIComponent(orgId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
                if (out.error) { showToast(out.error, 'error'); return; }
                showToast(done); renderTrialsCard(el);
            };
            el.querySelectorAll<HTMLElement>('[data-trial-extend]').forEach(b => b.addEventListener('click', () => patch(b.dataset.trialExtend!, { extendDays: defaultDays }, `Extended by ${defaultDays} days.`)));
            el.querySelectorAll<HTMLElement>('[data-trial-activate]').forEach(b => b.addEventListener('click', () => showConfirmationModal('Make this a permanent account? It will no longer expire.', () => patch(b.dataset.trialActivate!, { activate: true }, 'Account is now permanent.'))));
            el.querySelectorAll<HTMLElement>('[data-trial-cancel]').forEach(b => b.addEventListener('click', async () => {
                const out = await readApiJson(await apiFetch(`/api/trials?inviteId=${encodeURIComponent(b.dataset.trialCancel!)}`, { method: 'DELETE' }));
                if (out.error) { showToast(out.error, 'error'); return; }
                showToast('Link cancelled.'); renderTrialsCard(el);
            }));
        }

        /** Your own signed-in devices, with sign-out. */
        async function renderSessionsCard(el: HTMLElement) {
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Your devices</h3></div><div class="card-body">${stateLoading('Loading your devices…')}</div></div>`;
            let list: any[];
            try {
                const out = await readApiJson(await apiFetch('/api/sessions'));
                if (out.error) throw new Error(out.error);
                list = out.sessions;
            } catch (e: any) { el.innerHTML = `<div class="card"><div class="card-body">${stateError('load your devices', e)}</div></div>`; document.getElementById('state-retry')?.addEventListener('click', () => renderSessionsCard(el)); return; }
            const rows = list.map((s: any) => `<tr>
                <td><strong>${escapeHtml(s.device)}</strong>${s.current ? ' <span class="badge badge-success">This device</span>' : ''}</td>
                <td class="text-secondary">${escapeHtml(s.ip || '—')}</td>
                <td>${fmtWhen(s.lastUsedAt)}</td>
                <td class="text-secondary">${fmtWhen(s.createdAt)}</td>
                <td><button class="btn btn-outline" data-end-session="${escapeHtml(s.id)}" data-current="${s.current ? '1' : ''}">Sign out</button></td></tr>`).join('');
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Your devices (${list.length})</h3></div>
                <div class="card-body" style="overflow-x:auto;">
                    <p class="text-secondary">Everywhere you are signed in. If you do not recognise one, sign it out and change your password. Sessions end after 30 days without use, and always after 90 days.</p>
                    <table class="table table-sm"><thead><tr><th>Device</th><th>Network</th><th>Last active</th><th>Signed in</th><th></th></tr></thead><tbody>${rows}</tbody></table>
                    ${list.length > 1 ? '<button id="end-other-sessions" class="btn btn-outline" style="margin-top:0.75rem;">Sign out all other devices</button>' : ''}
                </div></div>`;
            el.querySelectorAll<HTMLElement>('[data-end-session]').forEach(btn => btn.addEventListener('click', async () => {
                const res = await readApiJson(await apiFetch(`/api/sessions?id=${encodeURIComponent(btn.dataset.endSession || '')}`, { method: 'DELETE' }));
                if (res.error) { showToast(res.error, 'error'); return; }
                if (btn.dataset.current) { window.location.reload(); return; }
                showToast('Signed out.');
                renderSessionsCard(el);
            }));
            document.getElementById('end-other-sessions')?.addEventListener('click', async () => {
                const res = await readApiJson(await apiFetch('/api/sessions?others=1', { method: 'DELETE' }));
                if (res.error) { showToast(res.error, 'error'); return; }
                showToast(`Signed out ${res.ended} other device${res.ended === 1 ? '' : 's'}.`);
                renderSessionsCard(el);
            });
        }

        /** Owners only: the organisation's recent security-relevant actions. */
        /** Members & Invites > WhatsApp alerts: who receives live brand alerts as WhatsApp messages (owners only; numbers are stored encrypted and never shown in full). */
        async function renderWaAlertsCard(el: HTMLElement | null) {
            if (!el) return;
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>WhatsApp alerts</h3></div><div class="card-body">${loadingHtml('Loading…')}</div></div>`;
            const box = el.querySelector<HTMLElement>('.card-body:last-child')!;
            let d: any;
            try { d = await readApiJson(await apiFetch('/api/wa-alerts')); if (d.error) throw new Error(d.error); } catch (e: any) { box.innerHTML = errorHtml(e.message); return; }
            const rows = (d.recipients || []).map((r: any) => `<tr><td>${escapeHtml(r.label || 'Recipient')}</td><td>•••• ${escapeHtml(r.last4)}</td><td>Agreed ${fullDate(r.optedInAt)}</td>
                <td><button class="btn btn-outline" data-wa-test="${escapeHtml(r.id)}" type="button">Send test</button> <button class="btn btn-outline" data-wa-del="${escapeHtml(r.id)}" type="button">Remove</button></td></tr>`).join('');
            box.innerHTML = `<p class="text-secondary">When a live alert is raised (negative or risk-flagged coverage about a client), these people also get it on WhatsApp. Messages come from the PRVAIL WhatsApp number as the approved template <code>${escapeHtml(d.template)}</code>. ${d.configured ? '' : '<strong>Not switched on yet:</strong> the site operator must set <code>WHATSAPP_SEND_TOKEN</code>, <code>WHATSAPP_SEND_PHONE_NUMBER_ID</code> and <code>MFA_ENCRYPTION_KEY</code>. You can add recipients now.'}</p>
                ${rows ? `<div style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Name</th><th>Number</th><th>Opt-in</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="text-secondary">No recipients yet.</p>'}
                ${(d.recipients || []).length < d.max ? `<div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:end; margin-top:0.75rem;">
                    <div class="form-control"><label for="waa-label">Name</label><input id="waa-label" class="input input-bordered w-full" maxlength="80"></div>
                    <div class="form-control"><label for="waa-phone">WhatsApp number with country code</label><input id="waa-phone" class="input input-bordered w-full" inputmode="tel" placeholder="60123456789" autocomplete="off"></div>
                    <button id="waa-add" class="btn btn-primary" type="button">Add</button></div>
                    <label style="display:block; margin-top:0.5rem;"><input type="checkbox" id="waa-optin"> This person agreed to receive WhatsApp alerts from us. WhatsApp only allows messaging people who opted in.</label>` : '<p class="text-secondary">The list is full.</p>'}`;
            const call = async (url: string, method: string, body?: any) => {
                const r = await readApiJson(await apiFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
                if (r.error) { showToast(r.error, 'error'); return null; }
                return r;
            };
            box.querySelector('#waa-add')?.addEventListener('click', async () => {
                const r = await call('/api/wa-alerts', 'POST', { label: (box.querySelector('#waa-label') as HTMLInputElement).value, phone: (box.querySelector('#waa-phone') as HTMLInputElement).value, optIn: (box.querySelector('#waa-optin') as HTMLInputElement).checked });
                if (r) { showToast('Added. Use Send test to check it.'); renderWaAlertsCard(el); }
            });
            box.querySelectorAll('[data-wa-test]').forEach((b) => b.addEventListener('click', async () => { if (await call(`/api/wa-alerts?test=${encodeURIComponent((b as HTMLElement).dataset.waTest!)}`, 'POST')) showToast('Test message sent.'); }));
            box.querySelectorAll('[data-wa-del]').forEach((b) => b.addEventListener('click', () => showConfirmationModal('Remove this number from WhatsApp alerts?', async () => {
                if (await call(`/api/wa-alerts?id=${encodeURIComponent((b as HTMLElement).dataset.waDel!)}`, 'DELETE')) renderWaAlertsCard(el);
            })));
        }

        async function renderAuditCard(el: HTMLElement) {
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Activity log</h3></div><div class="card-body"><div class="spinner"></div></div></div>`;
            const entries: any[] = [];
            let hasMore = false;
            const load = async (before?: number) => {
                const out = await readApiJson(await apiFetch('/api/audit' + (before ? `?before=${before}` : '')));
                if (out.error) throw new Error(out.error);
                entries.push(...out.entries); hasMore = out.hasMore;
            };
            const draw = () => {
                const rows = entries.map((e: any) => `<tr>
                    <td class="text-secondary" style="white-space:nowrap;">${fmtWhen(e.createdAt)}</td>
                    <td>${escapeHtml(e.actor || '—')}</td>
                    <td>${escapeHtml(AUDIT_LABELS[e.action] || e.action)}${e.target ? ' <strong>' + escapeHtml(e.target) + '</strong>' : ''}${e.detail ? '<div class="text-secondary">' + escapeHtml(e.detail) + '</div>' : ''}</td>
                    <td class="text-secondary">${escapeHtml(e.ip || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="text-secondary">Nothing recorded yet.</td></tr>';
                if (!entries.length) { el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Activity log</h3></div><div class="card-body">${stateEmpty('Nothing recorded yet', 'Sign-ins, invitations and other sensitive actions will appear here when they happen.')}</div></div>`; return; }
                el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Activity log</h3></div>
                    <div class="card-body" style="overflow-x:auto;">
                        <p class="text-secondary">Who signed in, who was invited or removed, and other sensitive actions in your organisation. Kept for 13 months. Network addresses are partly hidden.</p>
                        <table class="table table-sm"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Network</th></tr></thead><tbody>${rows}</tbody></table>
                        ${hasMore ? '<button id="audit-more" class="btn btn-outline" style="margin-top:0.75rem;">Show older</button>' : ''}
                    </div></div>`;
                document.getElementById('audit-more')?.addEventListener('click', async () => {
                    try { await load(entries[entries.length - 1].createdAt); draw(); } catch (e: any) { showToast(e.message, 'error'); }
                });
            };
            try { await load(); draw(); } catch (e: any) { el.innerHTML = `<div class="card"><div class="card-body">${stateError('load the activity log', e)}</div></div>`; document.getElementById('state-retry')?.addEventListener('click', () => renderAuditCard(el)); }
        }

        /** Plan and this month's usage against the plan's limits. */
        async function renderPlanCard(el: HTMLElement | null) {
            if (!el) return;
            try {
                const res = await apiFetch('/api/plan');
                const p = await readApiJson(res);
                if (p.error) throw new Error(p.error);
                const rows = p.metrics.map((m: any) => {
                    const pct = m.limit ? Math.min(100, Math.round((m.used / m.limit) * 100)) : 0;
                    return `<tr><td>${escapeHtml(m.label)}</td><td>${m.used}${m.limit ? ' of ' + m.limit : ' (unlimited)'}</td><td style="width:40%;">${m.limit ? `<progress max="100" value="${pct}" aria-label="${escapeHtml(m.label)} used" style="width:100%;"></progress>` : ''}</td></tr>`;
                }).join('');
                el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Plan and usage: ${escapeHtml(p.planName)}</h3></div><div class="card-body" style="overflow-x:auto;">
                    <table class="table table-sm"><thead><tr><th>Feature</th><th>Used this month (${escapeHtml(p.period)})</th><th></th></tr></thead><tbody>${rows}${p.clients ? `<tr><td>Clients</td><td>${p.clients.used} of ${p.clients.limit}</td><td></td></tr>` : ''}</tbody></table>
                    <p class="text-secondary" style="margin-top:0.75rem;">Allowances reset on the first day of each month (UTC). To change your plan, contact us.</p></div></div>`;
            } catch { el.innerHTML = ''; }
        }

        /** Data and privacy: owners can download everything their organisation holds, or permanently delete the organisation. */
        function renderPrivacyCard(el: HTMLElement | null) {
            if (!el) return;
            const orgName = String(authState.org?.name || '');
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Data and privacy</h3></div><div class="card-body">
                <p>Download a copy of everything your organisation holds in PRVAiL: clients, contacts, pitches, objectives, claim checks, team list and audit log. Passwords and one-time tokens are never included.</p>
                <button id="org-export" class="btn btn-outline" type="button">Download my organisation's data</button> <span id="org-export-msg" class="error-message" role="alert"></span>
                <hr style="margin:1.25rem 0;">
                <h4>Delete this organisation</h4>
                <p class="text-secondary">This permanently erases the organisation, its data, stored reports and every person who belongs to no other organisation. It cannot be undone. Download your data first.</p>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:0.75rem;">
                    <div class="form-control"><label for="org-del-name">Type the organisation name (${escapeHtml(orgName)})</label><input id="org-del-name" class="input input-bordered w-full" autocomplete="off"></div>
                    <div class="form-control"><label for="org-del-pass">Your password</label><input id="org-del-pass" type="password" class="input input-bordered w-full" autocomplete="current-password"></div>
                </div>
                <button id="org-delete" class="btn btn-outline" type="button">Delete organisation permanently</button> <span id="org-del-msg" class="error-message" role="alert"></span>
            </div></div>`;
            document.getElementById('org-export')?.addEventListener('click', async () => {
                const msg = document.getElementById('org-export-msg') as HTMLElement;
                msg.textContent = '';
                try {
                    const res = await apiFetch('/api/org-data');
                    if (!res.ok) throw new Error((await readApiJson(res)).error || 'Export failed.');
                    const blob = await res.blob();
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'prvail-export.json';
                    document.body.appendChild(a); a.click(); a.remove();
                    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
                } catch (e: any) { msg.textContent = e.message; }
            });
            document.getElementById('org-delete')?.addEventListener('click', () => {
                const msg = document.getElementById('org-del-msg') as HTMLElement;
                msg.textContent = '';
                const confirmName = (document.getElementById('org-del-name') as HTMLInputElement).value;
                const password = (document.getElementById('org-del-pass') as HTMLInputElement).value;
                if (!confirmName || !password) { msg.textContent = 'Enter the organisation name and your password.'; return; }
                showConfirmationModal(`Permanently delete "${orgName}" and all of its data? This cannot be undone.`, async () => {
                    try {
                        const res = await apiFetch('/api/org-data', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmName, password }) });
                        const out = await readApiJson(res);
                        if (!res.ok) throw new Error(out.error || 'Deletion failed.');
                        location.reload();
                    } catch (e: any) { msg.textContent = e.message; }
                });
            });
        }

        /** Two-step sign-in: turn it on with an authenticator app, see recovery codes once, turn it off. */
        async function renderMfaCard(el: HTMLElement | null) {
            if (!el) return;
            let st: any;
            try { st = await readApiJson(await apiFetch('/api/mfa')); if (st.error) throw new Error(st.error); } catch { el.innerHTML = ''; return; }
            const paint = (inner: string) => { el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Two-step sign-in</h3></div><div class="card-body">${inner}</div></div>`; };
            if (!st.available) { paint('<p class="text-secondary">Two-step sign-in is not available yet. The site owner needs to finish its set-up.</p>'); return; }
            if (st.enabled) {
                paint(`<p>Two-step sign-in is <strong>on</strong>. You need a code from your authenticator app each time you sign in. Recovery codes left: ${st.recoveryCodesLeft}.</p>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:0.75rem;">
                        <div class="form-control"><label for="mfa-off-pass">Password</label><input id="mfa-off-pass" type="password" class="input input-bordered w-full" autocomplete="current-password"></div>
                        <div class="form-control"><label for="mfa-off-code">Code</label><input id="mfa-off-code" class="input input-bordered w-full" autocomplete="one-time-code" inputmode="numeric" maxlength="11"></div>
                    </div>
                    <button id="mfa-off" class="btn btn-outline" type="button">Turn off</button> <span id="mfa-msg" class="error-message" role="alert"></span>`);
                document.getElementById('mfa-off')?.addEventListener('click', async () => {
                    const r = await apiFetch('/api/mfa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'disable', password: (document.getElementById('mfa-off-pass') as HTMLInputElement).value, code: (document.getElementById('mfa-off-code') as HTMLInputElement).value }) });
                    const d = await readApiJson(r);
                    if (!r.ok) { (document.getElementById('mfa-msg') as HTMLElement).textContent = d.error || 'Could not turn it off.'; return; }
                    showToast('Two-step sign-in is off.');
                    renderMfaCard(el);
                });
                return;
            }
            paint(`<p>Add a second step to sign-in. You will need an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password. Owners should turn this on.</p>
                <div class="form-control"><label for="mfa-pass">Your password</label><input id="mfa-pass" type="password" class="input input-bordered w-full" autocomplete="current-password"></div>
                <button id="mfa-begin" class="btn btn-primary" type="button">Set up</button> <span id="mfa-msg" class="error-message" role="alert"></span>`);
            document.getElementById('mfa-begin')?.addEventListener('click', async () => {
                const msg = document.getElementById('mfa-msg') as HTMLElement;
                const r = await apiFetch('/api/mfa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'begin', password: (document.getElementById('mfa-pass') as HTMLInputElement).value }) });
                const d = await readApiJson(r);
                if (!r.ok) { msg.textContent = d.error || 'Could not start set-up.'; return; }
                paint(`<p>1. In your authenticator app, add an account and enter this key (or open the link on your phone):</p>
                    <p><code style="font-size:1.1rem;letter-spacing:0.08em;word-break:break-all;">${escapeHtml(d.secret)}</code></p>
                    <p><a href="${escapeHtml(d.otpauth)}">Open in authenticator app</a></p>
                    <p>2. Enter the 6-digit code the app shows:</p>
                    <div class="form-control"><label for="mfa-code">Code</label><input id="mfa-code" class="input input-bordered w-full" autocomplete="one-time-code" inputmode="numeric" maxlength="6" style="max-width:10rem;"></div>
                    <button id="mfa-confirm" class="btn btn-primary" type="button">Turn on</button> <span id="mfa-msg" class="error-message" role="alert"></span>`);
                document.getElementById('mfa-confirm')?.addEventListener('click', async () => {
                    const r2 = await apiFetch('/api/mfa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'confirm', code: (document.getElementById('mfa-code') as HTMLInputElement).value }) });
                    const d2 = await readApiJson(r2);
                    if (!r2.ok) { (document.getElementById('mfa-msg') as HTMLElement).textContent = d2.error || 'That code is not right.'; return; }
                    paint(`<p class="success-message" role="status">Two-step sign-in is on.</p>
                        <p><strong>Save these recovery codes now.</strong> Each works once if you lose your phone. They will not be shown again.</p>
                        <pre style="user-select:all;font-size:1rem;">${d2.recoveryCodes.map((c: string) => escapeHtml(c)).join('\n')}</pre>
                        <button id="mfa-done" class="btn btn-outline" type="button">I have saved them</button>`);
                    document.getElementById('mfa-done')?.addEventListener('click', () => renderMfaCard(el));
                });
            });
        }

        /** Organisation name (owners). */
        function renderOrgCard(el: HTMLElement | null) {
            if (!el) return;
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Organisation</h3></div><div class="card-body">
                <div class="form-control"><label for="org-name-input">Organisation name</label><input id="org-name-input" class="input input-bordered w-full" maxlength="80" value="${escapeHtml(authState.org?.name || '')}"></div>
                <button id="org-name-save" class="btn btn-outline" type="button">Save name</button> <span id="org-name-msg" class="error-message" role="alert"></span>
            </div></div>`;
            document.getElementById('org-name-save')?.addEventListener('click', async () => {
                const msg = document.getElementById('org-name-msg') as HTMLElement;
                msg.textContent = '';
                const res = await apiFetch('/api/org', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: (document.getElementById('org-name-input') as HTMLInputElement).value }) });
                const out = await readApiJson(res);
                if (!res.ok) { fieldError('org-name-input', 'org-name-msg', (out.error || 'Could not rename the organisation.') + ' Try a different name, then save again.'); return; } clearFieldError('org-name-input', 'org-name-msg');
                if (out.name && authState.org) authState.org.name = out.name;
                renderUserMenu();
                showToast('Organisation name saved.');
            });
        }

        async function renderTeamView() {
            const container = document.getElementById('team-members-view');
            if (!container) return;
            container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading team…</p></div>`;
            let body: any;
            try {
                const res = await apiFetch('/api/team');
                body = await readApiJson(res);
                if (body.error) throw new Error(body.error);
                if (!Array.isArray(body.members) || !Array.isArray(body.invites)) throw new Error('The team list came back incomplete. Try again in a moment.');
            } catch (e: any) {
                container.innerHTML = stateError('load the team', e);
                document.getElementById('state-retry')?.addEventListener('click', () => renderTeamView());
                return;
            }
            body.members = body.members || []; body.invites = body.invites || [];
            const owner = body.canManage;
            const memberRows = body.members.map((m: any) => `
                <tr>
                    <td><strong>${escapeHtml(m.name || m.email)}</strong>${m.isYou ? ' <span class="text-secondary">(you)</span>' : ''}<div class="text-secondary">${escapeHtml(m.email)}</div></td>
                    <td>${owner && !m.isYou ? `<select class="select select-bordered w-full" data-role-user="${escapeHtml(m.id)}" aria-label="Role for ${escapeHtml(m.name || m.email)}">${['member', 'viewer', 'owner'].map(r => `<option value="${r}" ${r === m.role ? 'selected' : ''}>${roleLabel(r)}</option>`).join('')}</select>` : escapeHtml(roleLabel(m.role))}</td>
                    <td>${m.verified ? 'Confirmed' : '<span class="text-secondary">Not confirmed</span>'}</td>
                    <td>${owner && !m.isYou ? `<button class="btn btn-outline" data-reset-link="${escapeHtml(m.id)}">Reset link</button> <button class="btn btn-outline" data-remove-member="${escapeHtml(m.id)}">Remove</button>` : ''}</td>
                </tr>`).join('');
            const inviteRows = body.invites.map((i: any) => `
                <tr>
                    <td>${escapeHtml(i.email)}</td><td>${escapeHtml(roleLabel(i.role))}</td>
                    <td class="text-secondary">expires ${new Date(i.expiresAt * 1000).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })}</td>
                    <td><button class="btn btn-outline" data-cancel-invite="${escapeHtml(i.id)}">Cancel</button></td>
                </tr>`).join('');
            const box = teamLinkBox ? `
                <div class="card" style="margin-bottom:1.5rem;" role="status">
                    <div class="card-body pb-0"><h3>${escapeHtml(teamLinkBox.title)}</h3></div>
                    <div class="card-body">
                        <p>${escapeHtml(teamLinkBox.note)}</p>
                        <div style="display:flex; gap:0.5rem;"><input id="team-link-input" class="input input-bordered w-full" readonly value="${escapeHtml(teamLinkBox.link)}" aria-label="One-time link" /><button id="team-link-copy" class="btn btn-primary" type="button">Copy</button></div>
                        <p class="text-secondary" style="margin-top:0.5rem;">Share it only with the person it is for. It works once and cannot be shown again.</p>
                    </div>
                </div>` : '';
            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Team: Members &amp; Invites</h2>
                    <p class="text-secondary">${owner ? 'Invite colleagues, remove people who have left, and create one-time password reset links.' : 'These are the people in your organisation. Only an owner can invite or remove people.'} Up to ${body.maxMembers} members.</p>
                </div></div>
                ${box}
                ${owner ? `
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>Invite someone</h3></div>
                    <div class="card-body">
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="inv-email">Email</label><input id="inv-email" type="email" class="input input-bordered w-full" autocomplete="off" maxlength="254" /></div>
                            <div class="form-control"><label for="inv-role">Role</label><select id="inv-role" class="select select-bordered w-full"><option value="member">Member: uses the app</option><option value="viewer">Viewer: read-only</option></select></div>
                        </div>
                        <button id="inv-send" class="btn btn-primary">Create invitation</button> <span id="inv-msg" class="error-message" role="alert"></span>
                        <p class="text-secondary" style="margin-top:0.5rem;">${body.emailEnabled ? 'The invitation is emailed, and you also get a link to share yourself.' : 'Email is not set up yet, so you will get a link to send to them yourself.'}</p>
                    </div>
                </div>` : ''}
                <div class="card" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>Members (${body.members.length})</h3></div>
                    <div class="card-body" style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Person</th><th>Role</th><th>Email</th><th></th></tr></thead><tbody>${memberRows}</tbody></table></div></div>
                ${owner ? `<div class="card"><div class="card-body pb-0"><h3>Pending invitations (${body.invites.length})</h3></div>
                    <div class="card-body" style="overflow-x:auto;"><table class="table table-sm"><thead><tr><th>Email</th><th>Role</th><th>Expires</th><th></th></tr></thead><tbody>${inviteRows || '<tr><td colspan="4" class="text-secondary">No pending invitations.</td></tr>'}</tbody></table></div></div>` : ''}
                ${authState.user?.email === 'hello@prvail.my' || authState.user?.platformAdmin ? '<div id="team-access" style="margin-top:1.5rem;"></div><div id="team-trials" style="margin-top:1.5rem;"></div><div id="team-feedback" style="margin-top:1.5rem;"></div>' : ''}
                ${owner ? '<div id="team-org" style="margin-top:1.5rem;"></div>' : ''}
                <div id="team-plan" style="margin-top:1.5rem;"></div>
                <div id="team-mfa" style="margin-top:1.5rem;"></div>
                <div id="team-sessions" style="margin-top:1.5rem;"></div>
                ${owner ? '<div id="team-keys" style="margin-top:1.5rem;"></div>' : ''}
                ${owner ? '<div id="team-wa-alerts" style="margin-top:1.5rem;"></div>' : ''}
                <div id="team-spikes" style="margin-top:1.5rem;"></div>
                ${owner ? '<div id="team-audit" style="margin-top:1.5rem;"></div>' : ''}
                ${owner && authState.user?.email !== 'hello@prvail.my' ? '<div id="team-privacy" style="margin-top:1.5rem;"></div>' : ''}`;
            teamLinkBox = null;
            const trialsEl = container.querySelector('#team-trials') as HTMLElement | null;
            if (trialsEl) renderTrialsCard(trialsEl);
            const accessEl = container.querySelector('#team-access') as HTMLElement | null;
            if (accessEl) renderAccessRequestsCard(accessEl);
            const feedbackEl = container.querySelector('#team-feedback') as HTMLElement | null;
            if (feedbackEl) renderFeedbackCard(feedbackEl);
            renderOrgCard(container.querySelector('#team-org') as HTMLElement | null);
            renderPlanCard(container.querySelector('#team-plan') as HTMLElement);
            renderMfaCard(container.querySelector('#team-mfa') as HTMLElement);
            renderSessionsCard(container.querySelector('#team-sessions') as HTMLElement);
            if (owner) void renderKeysCard(container.querySelector('#team-keys') as HTMLElement | null);
            if (owner) void renderWaAlertsCard(container.querySelector('#team-wa-alerts') as HTMLElement | null);
            void renderSpikesCard(container.querySelector('#team-spikes') as HTMLElement | null, appState.clients.map((c) => ({ id: c.id, name: c.name })), owner);
            renderPrivacyCard(container.querySelector('#team-privacy') as HTMLElement | null);
            if (owner) renderAuditCard(container.querySelector('#team-audit') as HTMLElement);

            document.getElementById('team-link-copy')?.addEventListener('click', async () => {
                const input = document.getElementById('team-link-input') as HTMLInputElement;
                try { await navigator.clipboard.writeText(input.value); showToast('Link copied.'); } catch { input.select(); showToast('Press Ctrl+C to copy the link.'); }
            });
            document.getElementById('inv-send')?.addEventListener('click', async () => {
                const msg = document.getElementById('inv-msg')!;
                msg.textContent = '';
                const res = await apiFetch('/api/team', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: (document.getElementById('inv-email') as HTMLInputElement).value, role: (document.getElementById('inv-role') as HTMLSelectElement).value }) });
                const out = await res.json();
                if (out.error) { msg.textContent = out.error; return; }
                teamLinkBox = { title: 'Invitation created', note: out.emailed ? 'We emailed the invitation. You can also share this link yourself.' : 'Send this link to the person you are inviting.', link: out.link };
                renderTeamView();
            });
            container.querySelectorAll('[data-role-user]').forEach(sel => sel.addEventListener('change', async () => {
                const res = await apiFetch('/api/team', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: (sel as HTMLElement).dataset.roleUser, role: (sel as HTMLSelectElement).value }) });
                const out = await readApiJson(res);
                if (!res.ok) showToast(out.error || 'Could not change the role.', 'error'); else showToast('Role updated.');
                renderTeamView();
            }));
            container.querySelectorAll('[data-cancel-invite]').forEach(btn => btn.addEventListener('click', async () => {
                await apiFetch(`/api/team?inviteId=${encodeURIComponent((btn as HTMLElement).dataset.cancelInvite || '')}`, { method: 'DELETE' });
                renderTeamView();
            }));
            container.querySelectorAll('[data-remove-member]').forEach(btn => btn.addEventListener('click', () => {
                showConfirmationModal('Remove this person from your organisation? They will be signed out and lose access.', async () => {
                    const res = await apiFetch(`/api/team?userId=${encodeURIComponent((btn as HTMLElement).dataset.removeMember || '')}`, { method: 'DELETE' });
                    const out = await res.json();
                    if (out.error) showToast(out.error, 'error');
                    renderTeamView();
                });
            }));
            container.querySelectorAll('[data-reset-link]').forEach(btn => btn.addEventListener('click', async () => {
                const res = await apiFetch('/api/team', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resetFor: (btn as HTMLElement).dataset.resetLink }) });
                const out = await res.json();
                if (out.error) { showToast(out.error, 'error'); return; }
                teamLinkBox = { title: 'Password reset link', note: `Give this to the person so they can choose a new password. It expires in ${out.expiresInMinutes} minutes.`, link: out.link };
                renderTeamView();
            }));
        }

        // --- NEWS SOURCES (owner): manage the RSS feeds the puller reads, and see each one's health. Backed by /api/feeds. ---
        async function renderFeedsView() {
            const container = document.getElementById('workspace-feeds-view');
            if (!container) return;
            // The sources are shared by every organisation, so only the platform operator manages them (the API refuses anyone else).
            const isOperator = authState.user?.email === 'hello@prvail.my' || !!authState.user?.platformAdmin;
            if (!isOperator) {
                container.innerHTML = `<div class="view-header"><div><h2>News Sources</h2></div></div>
                    <div class="empty-state"><h4>Managed by the platform</h4><p>These sources are shared by every organisation, so they are managed by the platform operator. Tell us if there is a source you would like added.</p></div>`;
                return;
            }
            container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading news sources…</p></div>`;
            let body: any;
            try {
                const res = await apiFetch('/api/feeds');
                body = await readApiJson(res);
                if (body.error) throw new Error(body.error);
            } catch (e: any) {
                container.innerHTML = stateError('load the news sources', e);
                document.getElementById('state-retry')?.addEventListener('click', () => renderFeedsView());
                return;
            }
            const refresh = () => { void renderFeedsView(); };
            // Find more sources: an AI model suggests sites, the server checks each has a real feed, and the operator adds the ones they want.
            container.innerHTML = '<section id="feeds-discover" class="card"><div class="card-body"></div></section><div id="feeds-main"></div>';
            const disc = container.querySelector('#feeds-discover .card-body') as HTMLElement;
            disc.innerHTML = '<h3>Find more sources with AI</h3><p class="text-secondary">An AI model suggests Malaysian news sites, blogs, forums and community pages. Each is checked here first: it must allow readers and publish a working feed. Nothing is added until you add it.</p><div class="au-pick"><label for="disc-focus" class="sr-only">Focus (optional)</label><input id="disc-focus" class="input input-bordered" maxlength="120" placeholder="Focus, for example property, banking or Sabah (optional)" /> <button type="button" id="disc-go" class="btn btn-primary">Find sources</button></div><div id="disc-out" aria-live="polite"></div>';
            const out = disc.querySelector('#disc-out') as HTMLElement;
            (disc.querySelector('#disc-go') as HTMLButtonElement).addEventListener('click', async (ev) => {
                const go = ev.currentTarget as HTMLButtonElement; go.disabled = true;
                out.innerHTML = '<p class="text-secondary">Searching and checking sites. This can take up to a minute…</p>';
                try {
                    const r = await readApiJson(await apiFetch('/api/feeds-discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ focus: (disc.querySelector('#disc-focus') as HTMLInputElement).value }) }));
                    if (r.error) throw new Error(r.error);
                    out.innerHTML = (r.candidates.length ? '<ul class="dash-list">' + r.candidates.map((c: any, i: number) => `<li class="dash-headline"><strong>${escapeHtml(c.name)}</strong> <span class="text-secondary">(${escapeHtml(c.kind)}, ${c.items} recent items)</span><div class="text-secondary">${escapeHtml(c.feedUrl)}</div><button type="button" class="btn btn-outline btn-sm" data-add="${i}">Add this source</button></li>`).join('') + '</ul>' : '<p>No new working feeds were found this time.</p>')
                        + (r.skipped.length ? `<details><summary>${r.skipped.length} suggestions were skipped</summary><ul>${r.skipped.map((s: any) => `<li>${escapeHtml(s.name)}: ${escapeHtml(s.reason)}</li>`).join('')}</ul></details>` : '');
                    out.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => b.addEventListener('click', async () => {
                        const c = r.candidates[Number(b.dataset.add)]; b.disabled = true;
                        const res = await apiFetch('/api/feeds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: c.name, url: c.feedUrl }) });
                        const o = await readApiJson(res);
                        if (!res.ok || o.error) { showToast(o.error || 'Could not add the source.', 'error'); b.disabled = false; } else { showToast('Source added.'); b.textContent = 'Added'; }
                    }));
                } catch (e: any) { out.innerHTML = errorHtml(e.message); }
                go.disabled = false;
            });
            renderReact(container.querySelector('#feeds-main') as HTMLElement, <NewsSources feeds={body.feeds || []} actions={{
                add: async (input) => {
                    const res = await apiFetch('/api/feeds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
                    const out = await readApiJson(res);
                    if (!res.ok || out.error) return out.error || 'Could not add the source.';
                    showToast('Source added.');
                    refresh();
                    return null;
                },
                toggle: async (id, on) => {
                    const res = await apiFetch(`/api/feeds?id=${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: on ? 1 : 0 }) });
                    const out = await readApiJson(res);
                    if (!res.ok || out.error) showToast(out.error || 'Could not change the source.', 'error');
                    else showToast(on ? 'Source enabled.' : 'Source disabled.');
                    refresh();
                },
                remove: (id, name) => {
                    showConfirmationModal(`Remove "${name || 'this source'}"? The monitor will stop reading it. Stored headlines already pulled from it stay.`, async () => {
                        const res = await apiFetch(`/api/feeds?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
                        const out = await readApiJson(res);
                        if (!res.ok || out.error) showToast(out.error || 'Could not remove the source.', 'error');
                        else showToast('Source removed.');
                        refresh();
                    });
                },
            }} />);
        }

        // --- CLIENT COVERAGE: what the stored news and social coverage says about one client, from that client's watchlist ---
        let coverageDays = 30;
        let autoCoveragePdf = false; // set by the Weekly and Monthly report buttons: build the PDF once the period is drawn
        let coverageRange: { from: string; to: string } | null = null; // custom dates; null means use coverageDays
        const todayYmd = () => new Date().toISOString().slice(0, 10);
        const daysAgoYmd = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
        let coverageEditing = false;
        // --- ALL CLIENTS: every client's coverage side by side, worst news first ---
        let portfolioDays = 7;
        let portfolioSort: PortfolioSort = 'attention';
        let portfolioSeq = 0;

        async function renderPortfolioView(refresh = false) {
            const container = document.getElementById('client-portfolio-view');
            if (!container) return;
            const seq = ++portfolioSeq;
            const timer = window.setTimeout(() => { if (seq === portfolioSeq) container.innerHTML = `<div class="empty-state" role="status"><div class="spinner"></div><p>Reading coverage for every client…</p></div>`; }, 100);
            let data: any;
            try {
                const res = await apiFetch(`/api/client-coverage?portfolio=1&days=${portfolioDays}${refresh ? '&refresh=1' : ''}`);
                data = await readApiJson(res);
                if (data.error) throw new Error(data.error);
            } catch (e: any) {
                if (seq !== portfolioSeq) return;
                container.innerHTML = `<div class="empty-state"><h4>Couldn't load the overview</h4><p>${escapeHtml(e.message)}</p><button id="pf-retry" class="btn btn-primary" type="button">Try again</button></div>`;
                document.getElementById('pf-retry')?.addEventListener('click', () => renderPortfolioView(true));
                return;
            } finally { clearTimeout(timer); }
            if (seq !== portfolioSeq) return;

            const rows: any[] = data.clients || [];
            const sum = portfolioSummary(rows);
            const sorted = sortPortfolio(rows, portfolioSort);
            const kpi = (label: string, value: string, sub: string) => `<div class="card kpi"><div class="kpi__label">${label}</div><div class="kpi__value">${value}</div><div class="kpi__sub">${sub}</div></div>`;
            const periodText = `${portfolioDays} days from ${data.from}`;
            const card = (r: any) => {
                const flags = portfolioFlags(r);
                const tone = flags.some((f) => f.tone === 'bad') ? 'bad' : flags.some((f) => f.tone === 'good') ? 'good' : '';
                const sp = sparkPath(r.series, 84, 28);
                const delta = r.previous ? deltaText(r.mentions, r.previous.mentions) : '';
                const net = r.netSentiment === null ? '—' : (r.netSentiment > 0 ? '+' : '') + r.netSentiment;
                return `<article class="card pf-card pf-card--${tone || 'calm'}" data-card-client="${escapeHtml(r.id)}">
                    <div class="pf-card__head"><div><h3>${escapeHtml(r.name)}</h3>${r.industry ? `<div class="text-secondary pf-card__ind">${escapeHtml(r.industry)}</div>` : ''}</div>
                        <svg class="spark ${tone ? 'spark--' + tone : ''}" viewBox="0 0 84 28" role="img" aria-label="Mentions per day over the last ${portfolioDays} days"><path d="${sp.d}"/>${sp.last ? `<circle cx="${sp.last.x}" cy="${sp.last.y}" r="2.2"/>` : ''}</svg></div>
                    <div class="pf-card__nums">
                        <div><div class="pf-num">${r.mentions}</div><div class="text-secondary pf-sub">mentions${delta ? `<br>${escapeHtml(delta)}` : ''}</div></div>
                        <div><div class="pf-num">${net}</div><div class="text-secondary pf-sub">net sentiment<br>${r.tagged} tagged</div></div>
                        <div><div class="pf-num ${r.negative ? 'pf-num--neg' : ''}">${r.negative}</div><div class="text-secondary pf-sub">negative</div></div>
                    </div>
                    ${flags.length ? `<ul class="pf-flags">${flags.map((f) => `<li class="pf-flag pf-flag--${f.tone}">${escapeHtml(f.text)}</li>`).join('')}</ul>` : ''}
                    ${r.latestNegative ? `<p class="pf-neg"><span class="text-secondary">Latest negative:</span> ${r.latestNegative.url ? `<a href="${escapeHtml(r.latestNegative.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.latestNegative.title)}</a>` : escapeHtml(r.latestNegative.title)} <span class="text-secondary">· ${escapeHtml(r.latestNegative.source || '')}</span></p>` : ''}
                    ${!r.mentions && !flags.length ? '<p class="text-secondary pf-quiet">No coverage in this period.</p>' : ''}
                    <button type="button" class="btn btn-outline" data-open-client="${escapeHtml(r.id)}">Open coverage</button>
                </article>`;
            };
            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>All Clients</h2>
                        <p class="text-secondary">Coverage for every client you can see, with what changed since the period before. ${data.capped ? `Showing the first ${rows.length} of ${data.total} clients.` : ''} Updated ${escapeHtml(fmtWhen(data.generatedAt))}.</p>
                    </div>
                    <div class="pf-controls">
                        <select id="pf-days" class="select select-bordered w-full" aria-label="Period">${[7, 30].map((d) => `<option value="${d}" ${d === portfolioDays ? 'selected' : ''}>Last ${d} days</option>`).join('')}</select>
                        <select id="pf-sort" class="select select-bordered w-full" aria-label="Order clients by">${[['attention', 'Needs attention first'], ['mentions', 'Most mentions'], ['name', 'Name']].map(([v, l]) => `<option value="${v}" ${v === portfolioSort ? 'selected' : ''}>${l}</option>`).join('')}</select>
                        <button id="pf-refresh" class="btn btn-outline" type="button">Refresh</button>
                        <button id="pf-export" class="btn btn-outline" type="button" ${rows.length ? '' : 'disabled'}>Export CSV</button>
                    </div>
                </div>
                ${rows.length ? `<div class="kpi-grid">
                    ${kpi('Clients with coverage', `${sum.withCoverage} of ${sum.clients}`, escapeHtml(periodText))}
                    ${kpi('Mentions', String(sum.mentions), sum.previousMentions === null ? 'no earlier period to compare' : escapeHtml(deltaText(sum.mentions, sum.previousMentions)))}
                    ${kpi('Negative mentions', String(sum.negative), 'across all clients')}
                    ${kpi('Need a look', String(sum.needAttention), sum.needAttention ? 'clients with bad news to check' : 'no client with bad news')}
                </div>
                <div class="pf-grid">${sorted.map(card).join('')}</div>` : `<div class="empty-state"><h4>No clients yet</h4><p>Add a client to see its coverage here.</p><button id="pf-go-clients" class="btn btn-primary" type="button">Go to Clients</button></div>`}`;

            document.getElementById('pf-days')?.addEventListener('change', (e) => { portfolioDays = Number((e.target as HTMLSelectElement).value); renderPortfolioView(); });
            document.getElementById('pf-sort')?.addEventListener('change', (e) => { portfolioSort = (e.target as HTMLSelectElement).value as PortfolioSort; renderPortfolioView(); });
            document.getElementById('pf-refresh')?.addEventListener('click', () => renderPortfolioView(true));
            document.getElementById('pf-go-clients')?.addEventListener('click', () => switchView('clients-view'));
            container.querySelectorAll<HTMLElement>('[data-open-client]').forEach((b) => b.addEventListener('click', () => {
                appState.currentClientId = b.dataset.openClient || null;
                updateCurrentClient(); updateClientSwitcher();
                switchView('client-coverage-view');
            }));
            container.querySelectorAll<HTMLElement>('[data-card-client]').forEach((card) => card.addEventListener('click', (e) => {
                if ((e.target as HTMLElement).closest('a, button, select, input')) return; // links and buttons keep their own action
                card.querySelector<HTMLElement>('[data-open-client]')?.click();
            }));
            document.getElementById('pf-export')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement;
                btn.disabled = true;
                try {
                    const res = await apiFetch(`/api/client-coverage?portfolio=1&days=${portfolioDays}&export=csv`);
                    if (!res.ok) { const out = await res.json().catch(() => ({})); throw new Error(out.error || 'Could not export.'); }
                    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'coverage-all-clients.csv';
                    const url = URL.createObjectURL(await res.blob());
                    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    showToast('CSV exported.');
                } catch (err: any) { showToast(err.message || 'Could not export.', 'error'); }
                btn.disabled = false;
            });
        }

        const COVERAGE_PERIODS: [number, string][] = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months'], [730, 'Last 2 years'], [1095, 'Last 3 years'], [36500, 'All time']];
        let coverageSeq = 0; // each render takes a number; a slower, older request must not paint over a newer one
        const ALL_TIME_DAYS_UI = 36500; // the "All time" period; keep in step with ALL_TIME_DAYS in the API
        /** Axis label in the dashboard's style: "06 Nov" for a day, "Nov 26" for a month. */
        const coverageAxisLabel = (key: string, monthly: boolean) => monthly
            ? new Date(key + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
            : new Date(key + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });

        /** A skeleton shaped like Client Coverage while it loads: header, four KPI cards, two charts, a few mention rows. */
        const coverageSkeleton = (clientName: string) => `<div role="status" aria-busy="true">
            <span class="sr-only">Reading coverage for ${escapeHtml(clientName)}…</span>
            <div class="view-header"><div><div class="skeleton skeleton--title"></div><div class="skeleton skeleton--line skeleton--short"></div></div></div>
            <div class="kpi-grid">${'<div class="card kpi"><div class="skeleton skeleton--line skeleton--short"></div><div class="skeleton skeleton--title"></div><div class="skeleton skeleton--line"></div></div>'.repeat(4)}</div>
            <div class="dash-grid">
                <div class="card dash-wide"><div class="card-body"><div class="skeleton skeleton--chart"></div></div></div>
                <div class="card"><div class="card-body"><div class="skeleton skeleton--chart"></div></div></div>
                <div class="card dash-wide"><div class="card-body">${'<div class="skeleton skeleton--row"></div>'.repeat(3)}</div></div>
            </div></div>`;

        /** Only web addresses become links. */
        const httpUrl = (u: unknown) => /^https?:\/\//i.test(String(u || '')) ? String(u) : '#';
        const splitTerms = (text: string) => text.split(/[\n,]/).map(t => t.trim()).filter(Boolean);
        /** "CIMB: CIMB Bank, CIMB Group" per line -> competitors. A bare name uses itself as the term. */
        const parseCompetitors = (text: string) => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
            const i = l.indexOf(':');
            const name = (i < 0 ? l : l.slice(0, i)).trim();
            return { name, terms: i < 0 ? [name] : splitTerms(l.slice(i + 1)) };
        });
        const watchlistToText = (wl: any) => ({
            include: (wl?.include || []).join('\n'),
            exclude: (wl?.exclude || []).join('\n'),
            competitors: (wl?.competitors || []).map((c: any) => c.terms.length === 1 && c.terms[0] === c.name ? c.name : `${c.name}: ${c.terms.join(', ')}`).join('\n'),
        });

        async function renderClientCoverageView() {
            const container = document.getElementById('client-coverage-view');
            if (!container) return;
            const client = appState.currentClient;
            if (!client) {
                container.innerHTML = `<div class="view-header"><div><h2>Client Coverage</h2><p class="text-secondary">What the coverage says about one client, and how it compares with competitors.</p></div></div>
                    <div class="empty-state"><h4>Add a client first</h4><p>Client Coverage follows the brand names you give for a client.</p><button id="cc-go-clients" class="btn btn-primary" type="button">Go to Clients</button></div>`;
                document.getElementById('cc-go-clients')?.addEventListener('click', () => switchView('clients-view'));
                return;
            }
            const seq = ++coverageSeq;
            // A fast answer shows no loader at all. After 100ms, a skeleton the shape of the page (not a spinner: this wait is usually over a second).
            const skeletonTimer = window.setTimeout(() => { if (seq === coverageSeq) container.innerHTML = coverageSkeleton(client.name); }, 100);
            const periodQs = coverageRange ? `from=${coverageRange.from}&to=${coverageRange.to}` : `days=${coverageDays}`;
            let r: any;
            try {
                const url = `/api/client-coverage?clientId=${encodeURIComponent(client.id)}&${periodQs}`;
                const res = await apiFetch(url);
                r = await readApiJson(res);
                if (r.error) throw new Error(r.error);
            } catch (e: any) {
                if (seq !== coverageSeq) return;
                container.innerHTML = `<div class="empty-state"><h4>Couldn't load coverage</h4><p>${escapeHtml(e.message)}</p><button id="cc-retry" class="btn btn-primary" type="button">Try again</button></div>`;
                document.getElementById('cc-retry')?.addEventListener('click', () => renderClientCoverageView());
                return;
            } finally { clearTimeout(skeletonTimer); }
            if (seq !== coverageSeq) return; // the person changed the period or the client while this was loading
            const wl = r.watchlist, cov = r.coverage;
            const showForm = !wl || coverageEditing;
            const text = watchlistToText(wl);

            const form = !showForm ? '' : `
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>${wl ? 'Edit watchlist' : 'Tell us what to look for'}</h3></div>
                    <div class="card-body">
                        <p class="text-secondary">Matching is on whole words, any capital letters, over headlines and social posts. Put one name per line. We can't see article body text, so a brand named only inside an article is missed.</p>
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr)); gap:1rem;">
                            <div class="form-control"><label for="wl-include">Brand names and aliases</label><textarea id="wl-include" class="input input-bordered w-full" rows="5" placeholder="Maybank&#10;Malayan Banking">${escapeHtml(text.include)}</textarea><small class="text-secondary">A story that contains any of these counts as a mention.</small></div>
                            <div class="form-control"><label for="wl-exclude">Ignore stories containing <span class="text-secondary">(optional)</span></label><textarea id="wl-exclude" class="input input-bordered w-full" rows="5" placeholder="Maybank Foundation">${escapeHtml(text.exclude)}</textarea><small class="text-secondary">Removes look-alikes and noise.</small></div>
                            <div class="form-control"><label for="wl-competitors">Competitors <span class="text-secondary">(optional, up to 5)</span></label><textarea id="wl-competitors" class="input input-bordered w-full" rows="5" placeholder="CIMB&#10;Public Bank: Public Bank, PBB">${escapeHtml(text.competitors)}</textarea><small class="text-secondary">One per line. Add aliases after a colon.</small></div>
                        </div>
                        <div style="display:flex; gap:0.75rem; flex-wrap:wrap; margin-top:0.5rem;">
                            <button id="wl-preview" class="btn btn-outline" type="button">Preview matches</button>
                            <button id="wl-save" class="btn btn-primary" type="button">Save watchlist</button>
                            ${wl ? '<button id="wl-cancel" class="btn btn-outline" type="button">Cancel</button>' : ''}
                            <span id="wl-msg" class="error-message" role="alert"></span>
                        </div>
                        <div id="wl-preview-out" aria-live="polite" style="margin-top:1rem;"></div>
                    </div>
                </div>`;

            const kpi = (label: string, value: string, sub: string) => `<div class="card kpi"><div class="kpi__label">${label}</div><div class="kpi__value">${value}</div><div class="kpi__sub">${sub}</div></div>`;
            const ownShare = cov?.shareOfVoice?.find((v: any) => v.isClient);
            const hasRivals = (cov?.shareOfVoice?.length || 0) > 1;
            const prev = cov?.previous || null; // the period just before this one, when it can fairly be compared
            const mentionsDelta = prev && cov ? deltaText(cov.mentions, prev.mentions) : '';
            const sentimentDelta = prev && cov ? pointsText(cov.netSentiment, prev.netSentiment, cov.tagged, prev.tagged) : '';
            const insights = cov && cov.mentions > 0 ? coverageInsights(cov, client.name) : [];
            const insightsHtml = !insights.length ? '' : `<div class="card cc-insights" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>What changed</h3><span class="text-secondary">${prev ? `Compared with ${escapeHtml(prev.from)} to ${escapeHtml(prev.to)}` : 'This period'}. Worked out from the numbers on this page, with no AI.</span></div>
                <div class="card-body"><ul class="cc-insights__list">${insights.map((i) => `<li class="cc-insight cc-insight--${i.tone}"><span class="cc-insight__tag">${i.tone === 'bad' ? 'Watch' : i.tone === 'good' ? 'Good' : 'Note'}</span><span>${escapeHtml(i.text)}</span></li>`).join('')}</ul></div></div>`;
            const periodLabel = coverageRange ? `${coverageRange.from} to ${coverageRange.to}` : (COVERAGE_PERIODS.find(([d]) => d === r.days) || [0, `Last ${r.days} days`])[1] as string;
            const mentionLi = (m: any) => `
                <li class="mention-card" data-sent="${escapeHtml(String(m.sentiment || ''))}"><div class="mention-card-body">
                    <div class="mention-card__source"><span class="badge badge-ghost">${m.kind === 'social' ? 'Social' : 'News'}</span> ${outletMark(m.source)} <span class="text-secondary">· ${new Date(m.publishedAt * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
                    <p class="mention-card__content"><a href="${escapeHtml(httpUrl(m.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.title)}</a></p>
                    <div class="mention-card__footer">${m.sentiment ? `<div class="sentiment-tag sentiment-tag--${escapeHtml(String(m.sentiment).toLowerCase())}">${escapeHtml(m.sentiment)}</div>` : '<div class="sentiment-tag">Untagged</div>'}
                    ${m.matchedTerm ? `<div class="mention-card__author">matched “${escapeHtml(m.matchedTerm)}”</div>` : ''}${reviewControl(m)}${authState.role !== 'viewer' ? ' <button type="button" class="link-button" data-not-about="1" title="Add words to Ignore stories containing, so look-alike stories stop appearing">Not about this client</button>' : ''}</div>
                    ${headlineActions(m.title, m.url)}
                </div></li>`;
            const mentionsHtml = !cov ? '' : (cov.latest.map(mentionLi).join('') || '<li class="text-secondary">No mentions in this period.</li>');

            // --- empty and diagnostic states ---
            const zero = !!cov && cov.mentions === 0;
            const isAllTime = !coverageRange && r.days >= ALL_TIME_DAYS_UI;
            const canEdit = authState.role !== 'viewer';
            const noisy = (cov?.terms || []).filter((t: any) => t.stored && t.warning);
            const historyBody = `<p>The live feeds only reach back about three weeks. Load all the Malaysian news that names ${escapeHtml(client.name)} from the GDELT public archive, back to 2015. It takes about fifteen minutes and can be stopped and resumed.</p>
                ${canLoadHistory() ? '<button id="cc-load-history" class="btn btn-primary" type="button">Load all-time history</button>' : '<p class="text-secondary">' + historyNote() + '</p>'}
                <div id="cc-history-progress" aria-live="polite" style="margin-top:0.75rem;"></div>`;
            // Two different empties, two different next steps: nothing in THIS period (widen it) versus nothing at all (look further back, or fix the terms).
            const zeroState = !zero ? '' : `<div class="card" style="margin-bottom:1.5rem;"><div class="card-body"><div class="empty-state" role="status">${isAllTime ? `
                    <h4>No coverage found for ${escapeHtml(client.name)} yet</h4>
                    <p>Live feeds reach back about three weeks. Load all-time history to find older stories.</p>
                    ${canLoadHistory() ? '<button id="cc-load-history" class="btn btn-primary" type="button">Load all-time history</button><div id="cc-history-progress" aria-live="polite" style="margin-top:0.75rem;"></div>' : '<p class="text-secondary">' + historyNote() + '</p>'}
                    <button id="cc-review-terms" class="link-button" type="button">${noisy.length ? `Review ${noisy.length} search term${noisy.length === 1 ? '' : 's'} that look wrong` : 'Review search terms'}</button>` : `
                    <h4>No coverage in this period</h4>
                    <p>Older stories may name ${escapeHtml(client.name)}. Widen the period to check.</p>
                    <button id="cc-show-all" class="btn btn-primary" type="button">Show all time</button>`}
                </div></div></div>`;
            const termRows = (cov?.terms || []).map((t: any) => `
                <tr>
                    <td><strong>${escapeHtml(t.term)}</strong>${t.stored ? '' : ' <span class="text-secondary">(from the client name)</span>'}</td>
                    <td>${t.mentions ? String(t.mentions) : '<span class="text-secondary">No matches</span>'}</td>
                    <td>${t.warning ? `<span class="badge badge-ghost">${t.warning.kind === 'boilerplate' ? 'Not a name' : 'Too broad'}</span> <span class="text-secondary">${escapeHtml(t.warning.note)}</span>` : ''}</td>
                </tr>`).join('');
            const termsCard = !wl || !cov ? '' : `<details id="cc-terms" class="card cc-details" style="margin-bottom:1.5rem;" ${zero || noisy.length ? 'open' : ''}>
                <summary class="card-body pb-0"><h3>Search terms (${cov.terms.length})</h3>${cov.terms[0] ? `<span class="text-secondary cc-terms-peek">${escapeHtml(cov.terms[0].term)}${cov.terms.length > 1 ? ` +${cov.terms.length - 1}` : ''} · ${cov.terms.reduce((n: number, t: any) => n + (t.mentions || 0), 0)} matches</span>` : ''}${noisy.length ? `<span class="badge badge-ghost">${noisy.length} to check</span>` : ''}</summary>
                <div class="card-body" style="overflow-x:auto;">
                    <table class="table table-sm"><thead><tr><th>Term</th><th>Matches</th><th>Notes</th></tr></thead><tbody>${termRows}</tbody></table>
                    ${noisy.length && canEdit ? `<button id="cc-clean-terms" class="btn btn-outline" type="button" style="margin-top:0.75rem;">Remove ${noisy.length} noisy term${noisy.length === 1 ? '' : 's'}</button> <span id="cc-clean-msg" class="error-message" role="alert"></span>` : ''}
                </div></details>`;
            const historyDetails = cov && !zero && r.days > 90 ? `<details class="card cc-details" style="margin-bottom:1.5rem;"><summary class="card-body pb-0"><h3>Need older coverage?</h3></summary><div class="card-body">${historyBody}</div></details>` : '';

            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Client Coverage: ${escapeHtml(client.name)}</h2>
                        <p class="text-secondary">Mentions in the news and social coverage we have stored, matched to this client's watchlist.</p>
                    </div>
                    ${wl ? `<div style="display:flex; gap:0.75rem;">
                        <select id="cc-days" aria-label="Reporting period" class="select select-bordered w-full">${COVERAGE_PERIODS.map(([d, label]) => `<option value="${d}" ${!coverageRange && d === r.days ? 'selected' : ''}>${label}</option>`).join('')}<option value="custom" ${coverageRange ? 'selected' : ''}>Custom dates…</option></select>
                        ${showForm ? '' : '<button id="cc-edit" class="btn btn-outline" type="button">Edit watchlist</button>'}
                        ${cov && !zero ? '<button id="cc-export-csv" class="btn btn-outline" type="button">Export CSV</button><button id="cc-export-pdf" class="btn btn-outline" type="button">Export PDF</button><button id="cc-weekly" class="btn btn-outline" type="button">Weekly report</button><button id="cc-monthly" class="btn btn-outline" type="button">Monthly report</button>' : ''}
                    </div>` : ''}
                </div>
                <div id="cc-research"></div>
                ${coverageRange ? `<div class="card" style="margin-bottom:1rem;"><div class="card-body"><form id="cc-range-form" style="display:flex; gap:0.75rem; flex-wrap:wrap; align-items:flex-end;">
                    <div class="form-control" style="margin:0;"><label for="cc-from">From</label><input id="cc-from" type="date" class="input input-bordered w-full" min="2000-01-01" max="${todayYmd()}" value="${escapeHtml(coverageRange.from)}" required></div>
                    <div class="form-control" style="margin:0;"><label for="cc-to">To (included)</label><input id="cc-to" type="date" class="input input-bordered w-full" min="2000-01-01" max="${todayYmd()}" value="${escapeHtml(coverageRange.to)}" required></div>
                    <button class="btn btn-primary" type="submit">Show this period</button>
                    <span id="cc-range-msg" class="error-message" role="alert"></span></form></div></div>` : ''}
                ${cov && cov.truncated ? `<div class="card" style="margin-bottom:1rem;" role="status"><div class="card-body"><strong>More stories match than can be read at once.</strong> This view covers the newest ones, back to ${new Date((cov.coveredFrom || 0) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. To see older ones, choose <em>Custom dates…</em> and pick the dates you want.</div></div>` : ''}
                ${form}
                ${zeroState}
                ${zero ? termsCard : ''}
                ${cov && !zero ? `
                ${insightsHtml}
                <div class="card" id="cc-social-card" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>Social buzz, worldwide</h3></div><div class="card-body">
                    <p class="text-secondary" style="margin-top:0;">Live mentions and mood across X, TikTok, YouTube, Reddit and news around the world, for ${escapeHtml(client.name)}. This is global data: a small local brand may show little or nothing, and a name shared with other things can be mixed up with them. Each check uses one credit and is reused for 30 minutes.</p>
                    <button id="cc-social-go" class="btn btn-outline" type="button">Check social buzz (1 credit)</button> <button id="cc-social-posts" class="btn btn-outline" type="button">Show top posts (same check)</button>
                    <div id="cc-social-out" aria-live="polite" style="margin-top:0.75rem;"></div><div id="cc-social-list" aria-live="polite" style="margin-top:0.75rem;"></div></div></div>
                <div class="kpi-grid">
                    ${kpi('Mentions', String(cov.mentions), `${cov.news} news · ${cov.social} social${mentionsDelta ? `<br>${mentionsDelta}` : ''}`)}
                    ${kpi('Net sentiment', cov.netSentiment === null ? '—' : (cov.netSentiment > 0 ? '+' : '') + cov.netSentiment, (cov.tagged ? `${cov.tagged} tagged mentions` : 'no tagged mentions yet') + (sentimentDelta ? `<br>${sentimentDelta}` : ''))}
                    ${kpi('Share of voice', hasRivals && ownShare?.share !== null ? ownShare.share + '%' : '—', hasRivals ? 'against your named competitors' : (canEdit ? '<button type="button" class="link-button" id="cc-add-rivals">Add competitors to compare</button>' : 'add competitors to compare'))}
                    ${kpi('Top source', cov.topSources[0] ? escapeHtml(cov.topSources[0].source) : '—', cov.topSources[0] ? `${cov.topSources[0].n} mentions` : 'no mentions yet')}
                </div>
                <p class="text-secondary" style="margin:-0.35rem 0 1.25rem;font-size:0.8rem;">Net sentiment is positive minus negative, as a share of tagged stories. The range is −100 to +100. A change in points is a change on that scale. Tags are AI estimates unless they say reviewed.</p>
                <div class="dash-grid">
                    <div class="card dash-wide"><div class="card-body pb-0"><h3>Mentions per ${cov.granularity === 'month' ? 'month' : 'day'}</h3></div><div class="card-body"><div id="cc-daily-chart"></div></div></div>
                    <div class="card"><div class="card-body pb-0"><h3>Sentiment</h3></div><div class="card-body"><div id="cc-sentiment-chart"></div></div></div>
                    ${hasRivals ? '<div class="card"><div class="card-body pb-0"><h3>Share of voice</h3></div><div class="card-body"><div id="cc-voice-chart"></div></div></div>' : ''}
                    ${cov.topSources.length > 1 ? `<div class="card"><div class="card-body pb-0"><h3>Top sources</h3></div><div class="card-body"><ul class="dash-list">${cov.topSources.map((s: any) => `<li>${outletMark(s.source)} <span class="text-secondary">· ${s.n} mention${s.n === 1 ? '' : 's'}</span></li>`).join('')}</ul></div></div>` : ''}
                    <div class="card dash-wide cc-feed"><div class="card-body pb-0"><h3>Mentions, newest first</h3><p class="text-secondary" style="margin:0.15rem 0 0.35rem;font-size:0.8rem;">Sentiment tags are AI estimates from the headline. Check the story before you act on one.</p><div class="cc-filters" role="group" aria-label="Filter the mentions">${[['', 'All'], ['Positive', 'Positive'], ['Neutral', 'Neutral'], ['Negative', 'Negative']].map(([v, l], i) => `<button type="button" class="cc-filter" data-cc-filter="${v}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div></div><div class="card-body"><ul id="cc-mentions" class="mention-list" data-filter="" style="list-style:none; padding:0; margin:0;">${mentionsHtml}</ul>
                        <p id="cc-count" class="text-secondary" style="margin-top:0.75rem;">Showing ${cov.latest.length} of ${cov.mentions}</p>
                        ${cov.mentions > cov.latest.length ? '<button id="cc-more" class="btn btn-outline" type="button">Show more</button>' : ''}</div></div>
                </div>
                ${termsCard}
                ${historyDetails}` : ''}
                ${wl ? archiveTrendSlot() : ''}`;

            container.querySelectorAll<HTMLElement>('[data-cc-filter]').forEach((b) => b.addEventListener('click', () => {
                container.querySelectorAll<HTMLElement>('[data-cc-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
                document.getElementById('cc-mentions')?.setAttribute('data-filter', b.dataset.ccFilter || '');
            }));
            // --- form behaviour ---
            const read = () => ({
                include: splitTerms((document.getElementById('wl-include') as HTMLTextAreaElement).value),
                exclude: splitTerms((document.getElementById('wl-exclude') as HTMLTextAreaElement).value),
                competitors: parseCompetitors((document.getElementById('wl-competitors') as HTMLTextAreaElement).value),
            });
            const msg = (t: string) => { const el = document.getElementById('wl-msg'); if (el) el.textContent = t; };
            document.getElementById('cc-days')?.addEventListener('change', (e) => {
                const v = (e.target as HTMLSelectElement).value;
                if (v === 'custom') coverageRange = { from: daysAgoYmd(29), to: todayYmd() };
                else { coverageRange = null; coverageDays = Number(v); }
                renderClientCoverageView();
            });
            document.getElementById('cc-range-form')?.addEventListener('submit', (e) => {
                e.preventDefault();
                const from = (document.getElementById('cc-from') as HTMLInputElement).value, to = (document.getElementById('cc-to') as HTMLInputElement).value;
                const m = document.getElementById('cc-range-msg') as HTMLElement;
                if (!from || !to) { m.textContent = 'Choose both dates.'; return; }
                if (from > to) { m.textContent = 'The start date must be on or before the end date.'; return; }
                coverageRange = { from, to };
                renderClientCoverageView();
            });
            document.getElementById('cc-more')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement;
                const ul = document.getElementById('cc-mentions') as HTMLElement;
                const shown = ul.children.length;
                btn.disabled = true;
                try {
                    const res = await apiFetch(`/api/client-coverage?clientId=${encodeURIComponent(client.id)}&${periodQs}&list=1&offset=${shown}&limit=50`);
                    const out = await readApiJson(res);
                    if (!res.ok) throw new Error(out.error || 'Could not load more.');
                    const tmp = document.createElement('ul');
                    tmp.innerHTML = out.items.map(mentionLi).join('');
                    wireReviews(tmp, renderClientCoverageView);
                    wireHeadlineActions(tmp);
                    while (tmp.firstChild) ul.appendChild(tmp.firstChild);
                    (document.getElementById('cc-count') as HTMLElement).textContent = `Showing ${ul.children.length} of ${out.total}`;
                    if (ul.children.length >= out.total || !out.items.length) btn.remove(); else btn.disabled = false;
                } catch (err: any) { showToast(err.message, 'error'); btn.disabled = false; }
            });
            document.getElementById('cc-edit')?.addEventListener('click', () => { coverageEditing = true; renderClientCoverageView(); });
            const editAndFocus = (field: string, msg: string) => { coverageEditing = true; renderClientCoverageView(); setTimeout(() => { const f = document.getElementById(field) as HTMLTextAreaElement | null; if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); showToast(msg); } }, 400); };
            document.getElementById('cc-add-rivals')?.addEventListener('click', () => editAndFocus('wl-competitors', 'Add one competitor per line, then save the watchlist.'));
            document.querySelectorAll('[data-not-about]').forEach((el) => el.addEventListener('click', () => editAndFocus('wl-exclude', 'Add a word or phrase from the unrelated story, then save the watchlist.')));
            document.getElementById('cc-social-posts')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement, box = document.getElementById('cc-social-list')!;
                btn.disabled = true; box.innerHTML = '<div class="spinner"></div>';
                try {
                    const s = await readApiJson(await apiFetch(`/api/social-pulse?clientId=${encodeURIComponent(client.id)}&posts=1`));
                    if (s.error) throw new Error(s.error + (s.hint ? ' ' + s.hint : ''));
                    const posts: any[] = s.posts || [];
                    box.innerHTML = posts.length ? `<ul class="au-list">${posts.map((p) => `<li><div>${p.url ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.title || 'Open the post')}</a>` : escapeHtml(p.title)}
                        <div class="text-secondary au-list__ctx">${[p.network, p.creator, p.interactions != null ? p.interactions.toLocaleString('en-GB') + ' engagements' : '', p.at ? new Date(p.at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''].filter(Boolean).map((x) => escapeHtml(String(x))).join(' · ')}</div></div></li>`).join('')}</ul>
                        <p class="text-secondary" style="font-size:0.8rem;margin-bottom:0;">${s.cached ? 'Reused from a check in the last 30 minutes. ' : ''}Worldwide posts that mention “${escapeHtml(s.term)}”: check each one is really about this client.</p>`
                        : `<p class="text-secondary">No posts were found for “${escapeHtml(s.term)}”.</p>`;
                } catch (err: any) { box.innerHTML = `<p class="error-message">${escapeHtml(err.message || 'Could not load the posts.')}</p>`; }
                btn.disabled = false;
            });
            document.getElementById('cc-social-go')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement, out = document.getElementById('cc-social-out')!;
                btn.disabled = true; out.innerHTML = '<div class="spinner"></div>';
                try {
                    const res = await apiFetch(`/api/social-pulse?clientId=${encodeURIComponent(client.id)}`);
                    const s = await readApiJson(res);
                    if (s.error) throw new Error(s.error + (s.hint ? ' ' + s.hint : ''));
                    const n = (v: number | null) => v === null || v === undefined ? '—' : v.toLocaleString('en-GB');
                    out.innerHTML = !s.available
                        ? `<p><strong>No social data found for “${escapeHtml(s.term)}”.</strong> It is not tracked worldwide, or too small to show. That says nothing about local news coverage, which is above.</p>`
                        : `<div class="kpi-grid" style="margin-bottom:0.75rem;">
                            <div class="card kpi"><div class="kpi__label">Mentions (24h)</div><div class="kpi__value">${n(s.mentions)}</div></div>
                            <div class="card kpi"><div class="kpi__label">Engagements (24h)</div><div class="kpi__value">${n(s.interactions)}</div></div>
                            <div class="card kpi"><div class="kpi__label">Creators</div><div class="kpi__value">${n(s.contributors)}</div></div>
                            <div class="card kpi"><div class="kpi__label">Mood</div><div class="kpi__value">${s.sentiment === null ? '—' : s.sentiment + '%'}</div><div class="kpi__sub">${s.sentiment === null ? 'not provided for this name' : 'positive share, an AI estimate'}</div></div></div>
                           ${(s.byNetwork || []).length ? `<ul class="pf-flags">${s.byNetwork.map((x: any) => `<li class="pf-flag">${escapeHtml(x.network)} ${n(x.n)}</li>`).join('')}</ul>` : ''}
                           <p class="text-secondary" style="font-size:0.8rem;margin-bottom:0;">For “${escapeHtml(s.term)}”${s.cached ? ', reused from a check in the last 30 minutes' : ''}. Worldwide data, so check it is really about this client.</p>`;
                } catch (err: any) { out.innerHTML = `<p class="error-message">${escapeHtml(err.message || 'Could not load social buzz.')}</p>`; }
                btn.disabled = false;
            });
            // Export PDF builds a written report from the coverage numbers (report-briefing.ts), not a picture of the screen.
            document.getElementById('cc-export-pdf')?.addEventListener('click', (ev) => runDataReport(ev.currentTarget as HTMLButtonElement, async () => {
                const now = new Date(), c = cov!, net = c.netSentiment as number | null, sign = (v: number | null) => (v === null ? '—' : (v > 0 ? '+' : '') + v);
                const status = !c.tagged || net === null ? { k: 'collecting', label: 'Not enough tagged mentions yet' } : net > 5 ? { k: 'good', label: 'Favourable' } : net < -5 ? { k: 'watch', label: 'Watch' } : { k: 'stable', label: 'Balanced' };
                const model: CoverageModel = {
                    org: authState.org?.name || '', client: client.name, reference: reportReference(now), generated: formatStamp(now), periodLabel,
                    status, heroLine: `${client.name} was mentioned ${c.mentions} time${c.mentions === 1 ? '' : 's'} (${c.news} news, ${c.social} social)${c.tagged ? `, with net sentiment ${sign(net)} across ${c.tagged} tagged mentions` : ''}.`,
                    kpis: [
                        { label: 'Mentions', value: String(c.mentions), sub: `${c.news} news, ${c.social} social` },
                        { label: 'Net sentiment', value: sign(net), sub: c.tagged ? `${c.tagged} tagged mentions` : 'No tagged mentions yet', tone: net === null ? '' : net > 5 ? 'good' : net < -5 ? 'bad' : '' },
                        { label: 'Share of voice', value: hasRivals && ownShare?.share != null ? ownShare.share + '%' : '—', sub: hasRivals ? 'against named competitors' : 'No competitors named' },
                        { label: 'Top source', value: c.topSources[0]?.source || '—', sub: c.topSources[0] ? `${c.topSources[0].n} mentions` : 'No mentions yet' },
                    ],
                    insights, compareLabel: prev ? `Compared with ${prev.from} to ${prev.to}` : 'This period',
                    unit: c.granularity === 'month' ? 'month' : 'day',
                    days: c.byDay.map((d: any) => ({ label: coverageAxisLabel(d.day, c.granularity === 'month'), n: d.n, net: null })),
                    mix: { Positive: c.sentiment.Positive, Neutral: c.sentiment.Neutral, Negative: c.sentiment.Negative },
                    voice: (c.shareOfVoice || []).map((v: any) => ({ name: v.isClient ? client.name : v.name, n: v.mentions, share: v.share ?? null, isClient: !!v.isClient })),
                    sources: (c.topSources || []).map((x: any) => ({ name: x.source, n: x.n })),
                    mentions: c.latest.slice(0, 25).map((x: any) => ({ title: x.title, url: x.url, source: x.source, publishedAt: x.publishedAt, sentiment: x.sentiment || 'Untagged', extra: [x.kind === 'social' ? 'Social' : 'News', x.matchedTerm ? `matched “${x.matchedTerm}”` : ''].filter(Boolean).join('  ·  ') })),
                    totalMentions: c.mentions,
                    terms: (c.terms || []).map((t: any) => ({ term: t.term + (t.stored ? '' : ' (from the client name)'), mentions: t.mentions || 0, note: t.warning ? `${t.warning.kind === 'boilerplate' ? 'Not a name' : 'Too broad'}: ${t.warning.note}` : '' })),
                    notes: c.truncated ? ['More stories matched than can be read at once, so this report covers the newest ones. Choose custom dates to report on an older period.'] : [],
                };
                // A weekly or monthly report also carries a written summary of the period; if the AI is unavailable the report is still built without it.
                const kind = !coverageRange && r.days === 7 ? 'Weekly Report' : !coverageRange && r.days === 30 ? 'Monthly Report' : 'Client Coverage';
                if (kind !== 'Client Coverage' || c.mentions) {
                    try {
                        const sres = await readApiJson(await apiFetch('/api/period-summary', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: client.name, period: periodLabel, mentions: c.mentions, net: net, mix: model.mix, sources: model.sources.slice(0, 5).map((x) => x.name), headlines: c.latest.slice(0, 20).map((x: any) => ({ title: x.title, source: x.source, sentiment: x.sentiment || 'Untagged' })), insights: insights.map((i: any) => i.text).slice(0, 6) }) }));
                        if (!sres.error && sres.summary) { model.aiSummary = sres.summary; model.aiAction = sres.action || ''; }
                    } catch { /* built without the written summary */ }
                }
                if (kind !== 'Client Coverage') model.title = kind === 'Weekly Report' ? 'Weekly Report' : 'Monthly Report';
                buildCoveragePdf(jspdf.jsPDF, model).save(reportFileName(kind, client.name, now));
            }));
            { const rb = document.getElementById('cc-research'); if (rb && client.website) paintClientResearch(rb, client.id); }
            // One click for the weekly or monthly report: switch to that period, and the report is built as soon as the numbers are on screen.
            for (const [bid, days] of [['cc-weekly', 7], ['cc-monthly', 30]] as [string, number][]) {
                document.getElementById(bid)?.addEventListener('click', () => {
                    if (!coverageRange && coverageDays === days) { document.getElementById('cc-export-pdf')?.dispatchEvent(new MouseEvent('click')); return; }
                    coverageRange = null; coverageDays = days; autoCoveragePdf = true; renderClientCoverageView();
                });
            }
            if (autoCoveragePdf) { autoCoveragePdf = false; setTimeout(() => document.getElementById('cc-export-pdf')?.dispatchEvent(new MouseEvent('click')), 50); }
            // The CSV is built by the server (and written to the audit log), then saved by the browser.
            document.getElementById('cc-export-csv')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement;
                btn.disabled = true;
                try {
                    const res = await apiFetch(`/api/client-coverage?clientId=${encodeURIComponent(client.id)}&${periodQs}&export=csv`);
                    if (!res.ok) { const out = await res.json().catch(() => ({})); throw new Error(out.error || 'Could not export.'); }
                    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'client-coverage.csv';
                    const url = URL.createObjectURL(await res.blob());
                    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    showToast(res.headers.get('X-Rows-Truncated') === '1' ? 'Exported the newest stories only: more match than can be read at once. Choose a narrower period for the rest.' : 'CSV exported.');
                } catch (err: any) { showToast(err.message || 'Could not export.', 'error'); }
                btn.disabled = false;
            });
            document.getElementById('wl-cancel')?.addEventListener('click', () => { coverageEditing = false; renderClientCoverageView(); });
            document.getElementById('wl-preview')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement; msg('');
                const out = document.getElementById('wl-preview-out')!;
                btn.disabled = true; out.innerHTML = '<div class="spinner"></div>';
                try {
                    const res = await apiFetch('/api/client-coverage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ watchlist: read(), days: 30 }) });
                    const p = await res.json();
                    if (p.error) { out.innerHTML = ''; msg(p.error); return; }
                    const c = p.coverage;
                    out.innerHTML = `<p><strong>${c.mentions} mention${c.mentions === 1 ? '' : 's'}</strong> in the last 30 days${c.mentions ? ' (' + c.news + ' news, ' + c.social + ' social)' : ''}. ${c.mentions === 0 ? 'Try other spellings or aliases.' : 'Check these look right before saving:'}</p>
                        <ul class="dash-list">${c.latest.map((m: any) => `<li>${escapeHtml(m.title)} <span class="text-secondary">· ${outletMark(m.source)}${m.matchedTerm ? ' · matched “' + escapeHtml(m.matchedTerm) + '”' : ''}</span></li>`).join('')}</ul>`;
                } catch { out.innerHTML = ''; msg('Could not preview. Try again.'); } finally { btn.disabled = false; }
            });
            document.getElementById('wl-save')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement; msg(''); btn.disabled = true;
                const res = await apiFetch(`/api/clients?id=${encodeURIComponent(client.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ watchlist: read(), expectedUpdatedAt: client.updatedAt }) });
                const out = await res.json().catch(() => ({}));
                if (!res.ok || out.error) { msg(out.error || 'Could not save the watchlist.'); btn.disabled = false; if (out.code === 'conflict') { await fetchClients(); } return; }
                coverageEditing = false;
                await fetchClients();
                showToast('Watchlist saved.');
                renderClientCoverageView();
            });

            wireReviews(container, renderClientCoverageView);
            wireHeadlineActions(container);
            document.getElementById('cc-show-all')?.addEventListener('click', () => { coverageRange = null; coverageDays = ALL_TIME_DAYS_UI; renderClientCoverageView(); });
            document.getElementById('cc-review-terms')?.addEventListener('click', () => {
                const d = document.getElementById('cc-terms') as HTMLDetailsElement | null;
                if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); }
            });
            // One click removes the terms that look like page footer text or a fragment of the name. The rest of the watchlist is kept as is.
            document.getElementById('cc-clean-terms')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement;
                const note = document.getElementById('cc-clean-msg'); if (note) note.textContent = '';
                const drop = new Set(noisy.map((t: any) => String(t.term).toLowerCase()));
                const keep = (wl?.include || []).filter((t: string) => !drop.has(t.toLowerCase()));
                btn.disabled = true;
                const res = await apiFetch(`/api/clients?id=${encodeURIComponent(client.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                    // A watchlist needs at least one term: if every saved one was noise, the client's own name takes over.
                    body: JSON.stringify({ watchlist: { ...wl, include: keep.length ? keep : [client.name] }, expectedUpdatedAt: client.updatedAt }) });
                const out = await res.json().catch(() => ({}));
                if (!res.ok || out.error) { if (note) note.textContent = out.error || "Couldn't update the watchlist. Try again."; btn.disabled = false; if (out.code === 'conflict') await fetchClients(); return; }
                await fetchClients();
                showToast(`Removed ${drop.size} noisy term${drop.size === 1 ? '' : 's'}.`);
                renderClientCoverageView();
            });
            document.getElementById('cc-load-history')?.addEventListener('click', async (e) => {
                if (repBackfillRunning) return;
                const btn = e.currentTarget as HTMLButtonElement;
                const prog = document.getElementById('cc-history-progress')!;
                btn.disabled = true; repBackfillRunning = true; repBackfillCancel = false;
                try {
                    const out = await runHistoryBackfill(client.id, (m: string, pct?: number) => { prog.innerHTML = `<div>${escapeHtml(m)}</div>${pct !== undefined ? '<progress max="100" value="' + Math.round(pct) + '" style="width:100%;" aria-label="History progress"></progress>' : ''}`; });
                    showToast(`History loaded: ${out.found} new articles.` + (out.failed.length ? ` Some quarters failed (${out.failed.join(', ')}); run it again to retry.` : ''));
                    repBackfillRunning = false;
                    renderClientCoverageView();
                } catch (err: any) {
                    prog.innerHTML = `<p class="error-message" role="alert">${escapeHtml(err.message)}</p>`; btn.disabled = false; repBackfillRunning = false;
                }
            });

            // All-time trend from the coverage archive (archive-trend.ts); it shows its own "not connected" note when the archive is off.
            if (wl) mountArchiveTrend({ clientId: client.id, fetchJson: async (url) => readApiJson(await apiFetch(url)), escapeHtml });

            // --- charts ---
            if (!cov) return;
            const theme = document.body.classList.contains('dark') ? 'dark' : 'light';
            const axisColor = themeColor('--text-secondary', theme === 'dark' ? '#b0b3b8' : '#565e65');
            const axisStyle = { labels: { style: { colors: axisColor } } };
            const make = (key: string, sel: string, opts: any) => {
                if (appState.charts[key]) appState.charts[key].destroy();
                const el = document.querySelector(sel);
                if (!el) return;
                appState.charts[key] = new ApexCharts(el, { ...opts, tooltip: { theme }, grid: { borderColor: 'var(--border-color)' } });
                appState.charts[key].render();
            };
            make('ccDaily', '#cc-daily-chart', {
                series: [{ name: 'Mentions', data: cov.byDay.map((d: any) => d.n) }],
                chart: { type: 'bar', height: 260, toolbar: { show: false } }, dataLabels: { enabled: false }, plotOptions: { bar: { columnWidth: '70%' } },
                xaxis: { categories: cov.byDay.map((d: any) => coverageAxisLabel(d.day, cov.granularity === 'month')), tickAmount: cov.granularity === 'month' ? 12 : 10, labels: { style: { colors: axisColor, fontSize: '11px' }, rotate: -35, rotateAlways: false, hideOverlappingLabels: true, trim: false }, tooltip: { enabled: false } }, yaxis: { ...axisStyle, forceNiceScale: true, labels: { formatter: (v: number) => String(Math.round(v)), style: { colors: 'var(--text-secondary)' } } },
                colors: ['var(--primary)'],
            });
            const mix = cov.sentiment;
            if (mix.Positive + mix.Neutral + mix.Negative) {
                make('ccSentiment', '#cc-sentiment-chart', {
                    series: [mix.Positive, mix.Neutral, mix.Negative], labels: ['Positive', 'Neutral', 'Negative'], chart: { type: 'donut', height: 260 },
                    colors: ['var(--success)', 'var(--warning)', 'var(--danger)'], legend: { position: 'bottom', labels: { colors: 'var(--text-secondary)' } },
                });
            } else { const el = document.querySelector('#cc-sentiment-chart'); if (el) el.innerHTML = '<p class="text-secondary">No tagged mentions yet.</p>'; }
            if (hasRivals) {
                make('ccVoice', '#cc-voice-chart', {
                    series: [{ name: 'Mentions', data: cov.shareOfVoice.map((v: any) => v.mentions) }],
                    chart: { type: 'bar', height: 260, toolbar: { show: false } }, plotOptions: { bar: { horizontal: true, distributed: true } }, dataLabels: { enabled: true }, legend: { show: false },
                    xaxis: { categories: cov.shareOfVoice.map((v: any) => v.name), ...axisStyle }, yaxis: axisStyle,
                    colors: cov.shareOfVoice.map((v: any) => v.isClient ? 'var(--primary)' : 'var(--chart-color-2)'),
                });
            }
        }

        // --- AMEC helpers: the scope (all coverage or one client), the evaluation chain, indicators and tag review ---
        let measureClientId = ''; // '' = all stored coverage and organisation-level objectives
        const fmtNum = (n: number | null | undefined) => n === null || n === undefined ? '—' : new Intl.NumberFormat('en-MY', { maximumFractionDigits: 2 }).format(n);

        /** The "Report for" selector shared by the report and the indicator screens. */
        const measureScopeSelect = (id = 'measure-scope', value = measureClientId) =>
            `<select id="${id}" aria-label="Report for" class="select select-bordered w-full"><option value="">All coverage</option>${appState.clients.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === value ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select>`;
        function wireMeasureScope(rerender: () => void, id = 'measure-scope', set: (v: string) => void = (v) => { measureClientId = v; }) {
            document.getElementById(id)?.addEventListener('change', (e) => { set((e.target as HTMLSelectElement).value); rerender(); });
        }

        /** Plain-language labels for AMEC stages. */
        const STAGE_PLAIN: { [k: string]: { label: string; help: string } } = {
            objectives: { label: 'What you set out to do', help: 'The goals you agreed before the work started.' },
            inputs: { label: 'What you put in', help: 'Budget, staff time, and other resources.' },
            activities: { label: 'What you did', help: 'Releases issued, events held, pitches sent.' },
            outputs: { label: 'What was published', help: 'Articles and posts that appeared. This is coverage, not results.' },
            outtakes: { label: 'What people took away', help: 'Message pull-through and tone of coverage.' },
            outcomes: { label: 'What changed', help: 'Behaviour or attitude shifts you measured separately.' },
            impact: { label: 'What it was worth', help: 'Business or organisational effect, with evidence you entered.' },
        };

        /** The AMEC evaluation chain: every item says whether the platform measured it or a person entered it, and when. */
        function renderChainHtml(chain: any[]) {
            const row = (i: any) => `<tr>
                <td>${escapeHtml(i.label)}${i.note ? `<div class="text-secondary">${escapeHtml(i.note)}</div>` : ''}</td>
                <td>${i.value === null || i.value === undefined ? '—' : fmtNum(i.value)} ${escapeHtml(i.unit || '')}</td>
                <td>${i.target !== null && i.target !== undefined ? (i.comparator === 'atleast' ? '≥ ' : '≤ ') + fmtNum(i.target) : ''}</td>
                <td>${i.status ? statusBadge(i.status) : ''}</td>
                <td><span class="badge badge-ghost">${i.source === 'entered' ? 'Entered' : 'Measured'}</span>${i.asOf ? `<div class="text-secondary">as of ${escapeHtml(i.asOf)}</div>` : ''}${i.stale ? '<div class="error-message">out of date</div>' : ''}</td>
            </tr>`;
            const body = chain.map((st: any) => {
                const plain = STAGE_PLAIN[st.key] || { label: st.title, help: '' };
                const emptyMsg = st.key === 'inputs' || st.key === 'outcomes' || st.key === 'impact' ? 'Nothing entered yet. Add it under Outcomes & Impact.' : 'Nothing measured in this period.';
                const rows = st.items.map(row).join('') || `<tr><td colspan="5" class="text-secondary">${emptyMsg}</td></tr>`;
                return `<tr><th colspan="5" style="text-align:left; padding-top:1rem;"><span class="amec-stage-tag">${escapeHtml(st.title)}</span> ${escapeHtml(plain.label)}<div class="text-secondary" style="font-weight:400;font-size:0.8rem;">${escapeHtml(plain.help)}</div></th></tr>${rows}`;
            }).join('');
            return `<div class="card" style="margin-bottom:1.5rem;">
                <div class="card-body pb-0"><h3>Evaluation chain · objectives to impact</h3></div>
                <div class="card-body" style="overflow-x:auto;">
                    <div class="amec-ribbon" role="list" aria-label="Evaluation stages">${chain.map((st: any, i: number) => {
                        const plain = STAGE_PLAIN[st.key] || { label: st.title, help: '' };
                        const done = st.items && st.items.some((it: any) => it.value !== null && it.value !== undefined);
                        return `<div class="amec-ribbon__step amec-ribbon__step--${done ? 'done' : 'empty'}" role="listitem" title="${escapeHtml(plain.help)}"><span class="amec-ribbon__num">${i + 1}</span><span class="amec-ribbon__label">${escapeHtml(plain.label)}</span></div>`;
                    }).join('<span class="amec-ribbon__arrow" aria-hidden="true">→</span>')}</div>
                    <p class="text-secondary" style="margin-top:0.75rem;">Following the AMEC Integrated Evaluation Framework. <strong>Measured</strong> items come from coverage. <strong>Entered</strong> items are numbers your team supplied. Outcomes and impact cannot be read from news coverage alone.</p>
                    <table class="table table-sm"><thead><tr><th>Stage and measure</th><th>Value</th><th>Goal</th><th>Status</th><th>Source</th></tr></thead><tbody>${body}</tbody></table>
                </div></div>`;
        }

        /** Sentiment review control for one mention: confirm the AI's tag, or correct it. */
        const reviewControl = (m: any) => {
            const id = escapeHtml(m.id), kind = escapeHtml(m.kind);
            const options = ['Positive', 'Neutral', 'Negative'].map(x => `<option value="${x}" ${x === m.sentiment ? 'selected' : ''}>${x}</option>`).join('');
            return `<span class="mention-review" style="margin-left:0.5rem;">
                <select class="select select-bordered w-full" aria-label="Sentiment tag for this mention" data-review="${id}" data-kind="${kind}" style="width:auto; padding:2px 6px;">${m.sentiment ? '' : '<option value="" selected>Untagged</option>'}${options}</select>
                ${m.reviewed
                    ? `<span class="text-secondary">checked${m.sentiment !== m.aiSentiment ? `, AI said ${escapeHtml(m.aiSentiment || 'nothing')}` : ''}</span> <button type="button" class="link-button" data-review-undo="${id}" data-kind="${kind}">Undo</button>`
                    : (m.sentiment ? `<button type="button" class="link-button" title="Confirms the AI tag is right. It then counts as checked in your numbers." data-review-ok="${id}" data-kind="${kind}" data-value="${escapeHtml(m.sentiment)}">Looks right</button>` : '')}
            </span>`;
        };
        function wireReviews(container: HTMLElement, rerender: () => void) {
            const send = async (kind: string, id: string, value: string) => {
                if (!value) return;
                const res = await apiFetch('/api/tag-reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, itemId: id, field: 'sentiment', value }) });
                const out = await res.json().catch(() => ({}));
                if (!res.ok || out.error) { showToast(out.error || 'Could not save the review.', 'error'); return; }
                showToast(out.agreed ? 'Marked as correct.' : 'Saved. Your correction now applies to your numbers.');
                rerender();
            };
            container.querySelectorAll<HTMLSelectElement>('[data-review]').forEach(el => el.addEventListener('change', () => { void send(el.dataset.kind!, el.dataset.review!, el.value); }));
            container.querySelectorAll<HTMLElement>('[data-review-ok]').forEach(el => el.addEventListener('click', () => { void send(el.dataset.kind!, el.dataset.reviewOk!, el.dataset.value!); }));
            container.querySelectorAll<HTMLElement>('[data-review-undo]').forEach(el => el.addEventListener('click', async () => {
                const res = await apiFetch(`/api/tag-reviews?kind=${encodeURIComponent(el.dataset.kind!)}&itemId=${encodeURIComponent(el.dataset.reviewUndo!)}&field=sentiment`, { method: 'DELETE' });
                if (!res.ok) { showToast('Could not undo that.', 'error'); return; }
                rerender();
            }));
        }

        // --- OUTCOMES & IMPACT: indicators that people enter for the AMEC stages the platform cannot measure from coverage ---
        const STAGE_HELP: { [k: string]: string } = {
            input: 'What was put in: budget, staff hours.',
            activity: 'What was done besides pitching: releases issued, events held.',
            outtake: 'How the audience received it: awareness or recall from a survey.',
            outcome: 'Changes in attitude or behaviour: enquiries, sign-ups, web visits.',
            impact: 'Results for the organisation: sales, market share, a reputation score.',
        };

        async function renderIndicatorsView() {
            const container = document.getElementById('measure-indicators-view');
            if (!container) return;
            container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading indicators…</p></div>`;
            let body: any;
            try {
                const res = await apiFetch(`/api/indicators${measureClientId ? `?clientId=${encodeURIComponent(measureClientId)}` : ''}`);
                body = await readApiJson(res);
                if (body.error) throw new Error(body.error);
                if (!Array.isArray(body.indicators)) throw new Error('The indicator list came back incomplete. Try again in a moment.');
            } catch (e: any) {
                container.innerHTML = stateError('load indicators', e);
                document.getElementById('state-retry')?.addEventListener('click', () => renderIndicatorsView());
                return;
            }
            const today = new Date().toISOString().slice(0, 10);
            const card = (i: any) => `
                <div class="ind-row" style="border-top:1px solid var(--border-color); padding:1rem 0;">
                    <div style="display:flex; justify-content:space-between; gap:1rem; flex-wrap:wrap;">
                        <div>
                            <strong>${escapeHtml(i.name)}</strong>${i.unit ? ` <span class="text-secondary">(${escapeHtml(i.unit)})</span>` : ''}
                            <div class="text-secondary">${i.latest ? `${fmtNum(i.latest.value)} ${escapeHtml(i.unit || '')} on ${escapeHtml(i.latest.onDate)}${i.latest.note ? ' · ' + escapeHtml(i.latest.note) : ''}` : 'No values yet'}</div>
                            ${i.change !== null ? `<div class="text-secondary">${i.change >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(i.change))} since ${escapeHtml(i.previous.onDate)}</div>` : ''}
                            ${i.target !== null ? `<div class="text-secondary">Goal: ${i.comparator === 'atleast' ? 'at least' : 'at most'} ${fmtNum(i.target)}</div>` : ''}
                            ${i.stale ? '<div class="error-message">The latest value is more than 4 months old. Update it before reporting.</div>' : ''}
                        </div>
                        <div>${i.status ? statusBadge(i.status) : ''}</div>
                    </div>
                    <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.75rem; align-items:flex-end;">
                        <div class="form-control" style="margin:0;"><label>Value<input type="number" step="any" class="input input-bordered w-full" data-val-input="${escapeHtml(i.id)}" /></label></div>
                        <div class="form-control" style="margin:0;"><label>Date<input type="date" class="input input-bordered w-full" value="${today}" max="${today}" data-date-input="${escapeHtml(i.id)}" /></label></div>
                        <div class="form-control" style="margin:0; flex:1; min-width:180px;"><label>Where it came from<input class="input input-bordered w-full" maxlength="200" placeholder="e.g. CRM export, survey wave 2" data-note-input="${escapeHtml(i.id)}" /></label></div>
                        <button class="btn btn-outline" type="button" data-add-value="${escapeHtml(i.id)}">Add value</button>
                    </div>
                    ${i.history.length ? `<details style="margin-top:0.5rem;"><summary>History (${i.history.length})</summary>
                        <table class="table table-sm"><thead><tr><th>Date</th><th>Value</th><th>Source note</th><th></th></tr></thead><tbody>${[...i.history].reverse().map((h: any) => `<tr><td>${escapeHtml(h.onDate)}</td><td>${fmtNum(h.value)}</td><td>${escapeHtml(h.note || '')}</td><td><button class="btn btn-outline" type="button" data-del-value="${escapeHtml(h.id)}">Remove</button></td></tr>`).join('')}</tbody></table></details>` : ''}
                    ${body.canDelete ? `<div style="margin-top:0.5rem;"><button class="btn btn-outline" type="button" data-del-indicator="${escapeHtml(i.id)}">Delete this indicator</button></div>` : ''}
                </div>`;
            const stages = body.stages.map((st: any) => {
                const list = (body.indicators || []).filter((i: any) => i.stage === st.key);
                return `<div class="card" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>${escapeHtml(st.label)}</h3></div><div class="card-body"><p class="text-secondary">${escapeHtml(STAGE_HELP[st.key] || '')}</p>${list.map(card).join('') || '<p class="text-secondary">Nothing here yet.</p>'}</div></div>`;
            }).join('');

            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Outcomes &amp; Impact</h2>
                    <p class="text-secondary">Coverage shows outputs and tone. Outcomes and impact come from your own data: record each measure with its date and where the number came from, and the report shows it beside the coverage figures. Nothing here is estimated by the platform.</p>
                </div><div>${measureScopeSelect('ind-scope')}</div></div>
                <div class="card" style="margin-bottom:1.5rem;">
                    <div class="card-body pb-0"><h3>Add an indicator</h3></div>
                    <div class="card-body">
                        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:0.75rem;">
                            <div class="form-control"><label for="ind-stage">Stage</label><select id="ind-stage" class="select select-bordered w-full">${body.stages.map((s: any) => `<option value="${escapeHtml(s.key)}">${escapeHtml(s.label)}</option>`).join('')}</select></div>
                            <div class="form-control"><label for="ind-name">Name</label><input id="ind-name" class="input input-bordered w-full" maxlength="80" placeholder="e.g. Qualified leads" /></div>
                            <div class="form-control"><label for="ind-unit">Unit <span class="text-secondary">(optional)</span></label><input id="ind-unit" class="input input-bordered w-full" maxlength="20" placeholder="e.g. leads, RM, %" /></div>
                            <div class="form-control"><label for="ind-comparator">Goal <span class="text-secondary">(optional)</span></label><select id="ind-comparator" class="select select-bordered w-full"><option value="">No goal</option><option value="atleast">At least</option><option value="atmost">At most</option></select></div>
                            <div class="form-control"><label for="ind-target">Target</label><input id="ind-target" type="number" step="any" class="input input-bordered w-full" /></div>
                        </div>
                        <button id="ind-add" class="btn btn-primary" type="button">Add indicator</button> <span id="ind-msg" class="error-message" role="alert"></span>
                        <p class="text-secondary" style="margin-top:0.5rem;">${measureClientId ? 'These belong to the selected client.' : 'These are organisation-level. Choose a client above to record that client\'s own measures.'}</p>
                    </div>
                </div>
                ${stages}`;

            wireMeasureScope(renderIndicatorsView, 'ind-scope');
            const call = async (url: string, method: string, payload?: any) => {
                const res = await apiFetch(url, { method, headers: payload ? { 'Content-Type': 'application/json' } : undefined, body: payload ? JSON.stringify(payload) : undefined });
                const out = await res.json().catch(() => ({}));
                return { ok: res.ok && !out.error, out };
            };
            document.getElementById('ind-add')?.addEventListener('click', async () => {
                const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
                const r = await call('/api/indicators', 'POST', { stage: v('ind-stage'), name: v('ind-name'), unit: v('ind-unit'), comparator: v('ind-comparator') || null, target: v('ind-target'), clientId: measureClientId || null });
                if (!r.ok) { document.getElementById('ind-msg')!.textContent = r.out.error || 'Could not add the indicator.'; return; }
                renderIndicatorsView();
            });
            container.querySelectorAll<HTMLElement>('[data-add-value]').forEach(btn => btn.addEventListener('click', async () => {
                const id = btn.dataset.addValue!;
                const val = (attr: string) => (container.querySelector(`[${attr}="${id}"]`) as HTMLInputElement).value;
                const r = await call('/api/indicator-values', 'POST', { indicatorId: id, value: val('data-val-input'), date: val('data-date-input'), note: val('data-note-input') });
                if (!r.ok) { showToast(r.out.error || 'Could not save the value.', 'error'); return; }
                showToast(r.out.replaced ? 'Value for that date replaced.' : 'Value added.');
                renderIndicatorsView();
            }));
            container.querySelectorAll<HTMLElement>('[data-del-value]').forEach(btn => btn.addEventListener('click', async () => {
                const r = await call(`/api/indicator-values?id=${encodeURIComponent(btn.dataset.delValue!)}`, 'DELETE');
                if (!r.ok) { showToast(r.out.error || 'Could not remove the value.', 'error'); return; }
                renderIndicatorsView();
            }));
            container.querySelectorAll<HTMLElement>('[data-del-indicator]').forEach(btn => btn.addEventListener('click', () => {
                showConfirmationModal('Delete this indicator and all its recorded values?', async () => {
                    const r = await call(`/api/indicators?id=${encodeURIComponent(btn.dataset.delIndicator!)}`, 'DELETE');
                    if (!r.ok) { showToast(r.out.error || 'Could not delete the indicator.', 'error'); return; }
                    renderIndicatorsView();
                });
            }));
        }

        async function renderMeasureObjectivesView() {
            const container = document.getElementById('measure-objectives-view');
            if (!container) return;
            container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading measurement report…</p></div>`;
            let report: any;
            try {
                const res = await apiFetch(`/api/report?days=${measureDays}${measureClientId ? '&clientId=' + encodeURIComponent(measureClientId) : ''}`);
                report = await readApiJson(res);
                if (report.error) throw new Error(report.error);
                if (!report.scope || !report.impact) throw new Error('The report came back incomplete. Try again in a moment.');
            } catch (e: any) {
                container.innerHTML = stateError('load the report', e);
                document.getElementById('state-retry')?.addEventListener('click', () => renderMeasureObjectivesView());
                return;
            }

            if (report.needsWatchlist) {
                container.innerHTML = `<div class="view-header"><div><h2>Objectives &amp; Report</h2><p class="text-secondary">For ${escapeHtml(report.scope.name)}.</p></div><div>${measureScopeSelect()}</div></div>
                    <div class="empty-state"><h4>Set up this client's watchlist first</h4><p>A client's objectives and report are measured on its own mentions, which come from its watchlist (brand names, aliases and competitors).</p><button id="measure-go-coverage" class="btn btn-primary" type="button">Set up the watchlist</button></div>`;
                wireMeasureScope(renderMeasureObjectivesView);
                document.getElementById('measure-go-coverage')?.addEventListener('click', () => { appState.currentClientId = measureClientId; updateCurrentClient(); updateClientSwitcher(); switchView('client-coverage-view'); });
                return;
            }
            const scopeText = (o: any) => [o.sector, o.audience].filter(Boolean).join(' · ') || (report.scope.type === 'client' ? 'All of this client\'s coverage' : 'All coverage');
            const rowsHtml = report.impact.objectives.map((o: any) => `
                <tr>
                    <td><strong>${escapeHtml(o.name)}</strong><div class="text-secondary">${escapeHtml(scopeText(o))} · last ${o.days} days</div></td>
                    <td>${escapeHtml(MEASURE_METRICS[o.metric] || o.metric)}</td>
                    <td>${o.comparator === 'atleast' ? '≥' : '≤'} ${o.target}</td>
                    <td>${o.value === null ? '—' : o.value} <span class="text-secondary">(n=${o.sampleSize})</span></td>
                    <td>${statusBadge(o.status)}</td>
                    <td><button class="btn btn-outline" data-delete-objective="${escapeHtml(o.id)}">Delete</button></td>
                </tr>`).join('') || `<tr><td colspan="6" class="text-secondary">No objectives yet. Add one above: a clear, measurable objective is the starting point of the Barcelona Principles.</td></tr>`;

            const out = report.outputs, oc = report.outcomes, mix = oc.sentimentMix;
            const sourcesHtml = out.bySource.map((s: any) => `<li>${escapeHtml(s.source)} <span class="text-secondary">(${s.n})</span></li>`).join('');
            const audienceHtml = oc.byAudience.map((a: any) => `<tr><td>${escapeHtml(a.audience)}</td><td>${a.articles}</td><td>${a.netSentiment === null ? '—' : (a.netSentiment > 0 ? '+' : '') + a.netSentiment}</td></tr>`).join('')
                || `<tr><td colspan="3" class="text-secondary">No audience-tagged coverage yet. Pull the feed to tag more articles.</td></tr>`;

            container.innerHTML = `
                <div class="view-header">
                    <div>
                        <h2>Objectives &amp; Report</h2>
                        <p class="text-secondary">Aligned to AMEC Barcelona Principles V4.0. ${report.scope.type === 'client' ? 'For <strong>' + escapeHtml(report.scope.name) + '</strong>, measured on this client\'s own mentions' : 'Measured on all stored coverage'} over the last ${report.days >= 365 ? (report.days >= 1095 ? '3 years' : report.days >= 730 ? '2 years' : '12 months') : report.days + ' days'}, with no advertising value equivalents (AVEs).</p>
                    </div>
                    <div style="display:flex; gap:0.75rem; flex-wrap:wrap;">
                        ${measureScopeSelect()}
                        <select id="measure-days" aria-label="Reporting period" class="select select-bordered w-full">
                            ${[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months'], [730, 'Last 2 years'], [1095, 'Last 3 years'], [36500, 'All time']].map(([d, label]) => `<option value="${d}" ${d === report.days ? 'selected' : ''}>${label}</option>`).join('')}
                        </select>
                        <button id="export-measure-pdf-button" class="btn btn-outline">Export as PDF</button>
                    </div>
                </div>
                ${report.scope.type === 'client' && report.days > 90 ? `<div class="card" style="margin-bottom:1rem;"><div class="card-body">
                    <p><strong>Older than a few weeks?</strong> The live feeds only reach back a short way. Load all the Malaysian news coverage, back to 2015, for ${escapeHtml(report.scope.name)} from the GDELT public archive (about five minutes, can be stopped and resumed). Only headlines that name the client are kept.</p>
                    ${canLoadHistory() ? '<button id="measure-load-history" class="btn btn-primary" type="button">Load all-time history</button>' : '<p class="text-secondary">' + historyNote() + '</p>'}
                    <div id="measure-history-progress" aria-live="polite" style="margin-top:0.75rem;"></div>
                </div></div>` : ''}
                ${(() => {
                    const steps = measureSteps({ needsWatchlist: report.needsWatchlist, objectives: report.impact.total, articles: report.outputs?.articles || 0, reviewed: report.dataQuality?.reviewed || 0, snapshots: 0 });
                    const p = measureProgress(steps), next = measureNext(steps.filter((s) => s.id !== 'snapshot')) || measureNext(steps);
                    return `<div class="card ms-guide" style="margin-bottom:1.5rem;"><div class="card-body pb-0"><h3>Your measurement checklist (<span id="ms-count">${p.done}</span> of ${p.total})</h3></div><div class="card-body">
                        <ol class="ms-steps">${steps.map((s) => `<li id="ms-step-${s.id}" class="${s.done ? 'is-done' : ''}"><span class="ms-step__mark" aria-hidden="true">✓</span><div><strong>${escapeHtml(s.label)}</strong><div class="text-secondary">${escapeHtml(s.hint)}</div></div></li>`).join('')}</ol>
                        ${next ? `<p class="ms-next"><strong>Next:</strong> ${escapeHtml(next.label)}. <button type="button" class="link-button" data-ms-go="${next.target}">Go there</button></p>` : '<p class="ms-next"><strong>All steps are done.</strong></p>'}</div></div>`;
                })()}
                <div id="measure-export-content">
                    <div class="card" style="margin-bottom:1.5rem;">
                        <div class="card-body pb-0"><h3>1 · Set a measurable objective</h3></div>
                        <div class="card-body">
                            <p class="text-secondary" style="margin-top:0;">Start from one of these, then change anything you like:</p>
                            <div class="ms-templates" role="group" aria-label="Objective templates">${OBJECTIVE_TEMPLATES.map((t) => `<button type="button" class="ms-template" data-template="${t.id}"><strong>${escapeHtml(t.label)}</strong><span class="text-secondary">${escapeHtml(t.why)}</span></button>`).join('')}</div>
                            <div class="form-control"><label for="obj-name">Objective name</label><input id="obj-name" class="input input-bordered w-full" maxlength="120" placeholder="e.g. Keep net sentiment above 0 among investors" /></div>
                            <div id="obj-grid" class="obj-grid" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:0.75rem;">
                                <div class="form-control"><label for="obj-metric">Metric</label><select id="obj-metric" class="select select-bordered w-full">${MEASURE_METRIC_CHOICES.map(k => `<option value="${k}">${MEASURE_METRICS[k]}</option>`).join('')}</select></div>
                                <div class="form-control"><label for="obj-comparator">Goal</label><select id="obj-comparator" class="select select-bordered w-full"><option value="atleast">At least</option><option value="atmost">At most</option></select></div>
                                <div class="form-control"><label for="obj-target">Target</label><input id="obj-target" type="number" class="input input-bordered w-full" value="50" /></div>
                                <div class="form-control"><label for="obj-client">Applies to</label><select id="obj-client" class="select select-bordered w-full"><option value="">All coverage</option>${appState.clients.filter((c: any) => c.watchlist).map(c => `<option value="${escapeHtml(c.id)}" ${c.id === measureClientId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></div>
                                <div class="form-control ms-more"><label for="obj-days">Window (days, up to 1095)</label><input id="obj-days" type="number" min="1" max="1095" class="input input-bordered w-full" value="30" /></div>
                                <div class="form-control ms-more"><label for="obj-sector">Sector (optional)</label><select id="obj-sector" class="select select-bordered w-full">${optionList(INTEL_SECTORS, 'Any')}</select></div>
                                <div class="form-control ms-more"><label for="obj-audience">Stakeholder audience (optional)</label><select id="obj-audience" class="select select-bordered w-full">${optionList(INTEL_AUDIENCES, 'Any')}</select></div>
                            </div>
                            <p class="text-secondary" style="margin:0.5rem 0 0;font-size:0.8rem;">Net sentiment runs from −100 (all negative) to +100 (all positive). Combined net sentiment uses the same scale and adds the client's WhatsApp messages to the news.</p>
                            <button id="obj-more" type="button" class="link-button" aria-expanded="false" style="margin-top:0.5rem;">More options: time window, sector, audience</button><br />
                            <button id="obj-add" class="btn btn-primary" style="margin-top:0.75rem;">Add objective</button>
                            <span id="obj-msg" class="text-secondary" style="margin-left:0.75rem;"></span>
                        </div>
                    </div>

                    <div class="card" style="margin-bottom:1.5rem;">
                        <div class="card-body pb-0"><h3>Impact · objectives (${report.impact.met} of ${report.impact.total} met)</h3></div>
                        <div class="card-body" style="overflow-x:auto;">
                            <table class="table table-sm"><thead><tr><th>Objective</th><th>Metric</th><th>Target</th><th>Measured</th><th>Status</th><th></th></tr></thead><tbody>${rowsHtml}</tbody></table>
                        </div>
                    </div>

                    ${renderChainHtml(report.chain || [])}
                    <div class="card amec-guide" style="margin-bottom:1.5rem;">
                        <div class="card-body">
                            <div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap;">
                                <img src="/amec-ai.png" alt="" width="72" height="72" style="border-radius:50%;flex:none;" decoding="async">
                                <div style="flex:1;min-width:14rem;"><h3 style="margin:0;">AMEC guide <span class="amec-stage-tag">AI estimate</span></h3>
                                <p class="text-secondary" style="margin:.25rem 0 0;">Ask how AMEC works, or what to add to get a real result. It reads which stages of your chain are still empty and tells you, step by step, what to enter and where.</p></div>
                            </div>
                            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin:0.75rem 0;">
                                <button type="button" class="btn btn-outline" data-amec-q="What should I add first to get a meaningful AMEC result?">What should I add first?</button>
                                <button type="button" class="btn btn-outline" data-amec-q="Explain outputs, outtakes, outcomes and impact in plain words, with an example for my work.">Explain the stages</button>
                                <button type="button" class="btn btn-outline" data-amec-q="How do I show a real outcome, not just coverage?">Show a real outcome</button>
                            </div>
                            <form id="amec-guide-form" style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                                <label for="amec-guide-q" class="sr-only">Ask the AMEC guide</label>
                                <input id="amec-guide-q" class="input input-bordered" style="flex:1;min-width:14rem;" maxlength="600" placeholder="Ask anything about measuring this client">
                                <button class="btn btn-primary" type="submit">Ask</button>
                            </form>
                            <div id="amec-guide-out" role="status" aria-live="polite" style="margin-top:0.75rem;"></div>
                        </div>
                    </div>
                    <div class="card" style="margin-bottom:1.5rem;">
                        <div class="card-body pb-0"><h3>AI assistant <span class="amec-stage-tag">Estimate</span></h3></div>
                        <div class="card-body">
                            <p class="text-secondary" style="margin-top:0;">Suggestions are grounded in your current numbers. Review before use. AI does not invent outcomes or impact.</p>
                            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
                                <button type="button" id="ai-suggest-objectives" class="btn btn-outline">Suggest objectives</button>
                                <button type="button" id="ai-draft-narrative" class="btn btn-outline">Draft narrative</button>
                            </div>
                            <div id="ai-amec-output" class="text-secondary"></div>
                        </div>
                    </div>

                    <div class="insights-grid">
                        <div class="card">
                            <div class="card-body pb-0"><h3>Outputs</h3></div>
                            <div class="card-body">
                                <div class="propagation-metric"><span class="propagation-metric__label">Articles collected</span><span class="propagation-metric__value">${out.articles}</span></div>
                                <div class="propagation-metric"><span class="propagation-metric__label">Distinct sources</span><span class="propagation-metric__value">${out.sources}</span></div>
                                <p class="text-secondary" style="margin:0.5rem 0;">Channels: ${escapeHtml(out.channels.join(', '))}</p>
                                <div class="ai-report-section"><h4>Top sources</h4><ul>${sourcesHtml || '<li>None yet</li>'}</ul></div>
                            </div>
                        </div>
                        <div class="card">
                            <div class="card-body pb-0"><h3>Outcomes · sentiment of coverage</h3></div>
                            <div class="card-body">
                                <div class="propagation-metric"><span class="propagation-metric__label">Net sentiment</span><span class="propagation-metric__value">${oc.netSentiment === null ? '—' : (oc.netSentiment > 0 ? '+' : '') + oc.netSentiment}</span></div>
                                <div id="measure-sentiment-chart"></div>
                            </div>
                        </div>
                        <div class="card" style="grid-column:1 / -1;">
                            <div class="card-body pb-0"><h3>Outcomes · by stakeholder audience</h3></div>
                            <div class="card-body" style="overflow-x:auto;">
                                <table class="table table-sm"><thead><tr><th>Audience</th><th>Articles</th><th>Net sentiment</th></tr></thead><tbody>${audienceHtml}</tbody></table>
                            </div>
                        </div>
                    </div>
                    <p class="text-secondary" style="margin-top:1rem;">Both quantitative counts and qualitative context (the linked headlines in the Live Feed) should be read together. Sentiment and audience labels are AI-assigned from headlines; see Methodology &amp; Ethics for limits.</p>
                </div>`;

            wireMeasureScope(renderMeasureObjectivesView);
            document.getElementById('measure-days')?.addEventListener('change', (e) => { measureDays = Number((e.target as HTMLSelectElement).value); renderMeasureObjectivesView(); });

            // The AMEC guide: explains AMEC and gives the steps to enter what is missing, from the empty stages of this chain.
            const guideOut = document.getElementById('amec-guide-out');
            const askGuide = async (question: string) => {
                if (!guideOut) return;
                guideOut.innerHTML = '<div class="spinner"></div> Thinking…';
                try {
                    const stages = (report.chain || []).map((st: any) => ({ key: st.key, items: (st.items || []).length, entered: (st.items || []).filter((i: any) => i.source === 'entered').length }));
                    const res = await apiFetch('/api/amec-guide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, clientId: measureClientId || undefined, stages, objectives: (report.impact?.objectives || []).length }) });
                    const d = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(d.error || 'The guide could not answer.');
                    guideOut.innerHTML = '<p>' + escapeHtml(d.answer || '') + '</p>'
                        + (d.gap ? '<p><strong>Fill first:</strong> ' + escapeHtml(d.gap) + '</p>' : '')
                        + (d.steps && d.steps.length ? '<ol>' + d.steps.map((x: any) => '<li><strong>' + escapeHtml(x.title) + '</strong>' + (x.where ? ' <span class="text-secondary">in ' + escapeHtml(x.where) + '</span>' : '') + (x.how ? '<div>' + escapeHtml(x.how) + '</div>' : '') + (x.example ? '<div class="text-secondary">' + escapeHtml(x.example) + '</div>' : '') + '</li>').join('') + '</ol>' : '')
                        + '<p class="text-secondary">' + estimateBadge() + ' Guidance, not a result. The numbers you enter must come from your own measurement.</p>';
                } catch (e: any) { guideOut.innerHTML = '<p class="error-message">' + escapeHtml(e.message) + '</p>'; }
            };
            document.querySelectorAll('[data-amec-q]').forEach(b => b.addEventListener('click', () => askGuide((b as HTMLElement).dataset.amecQ || '')));
            document.getElementById('amec-guide-form')?.addEventListener('submit', (e) => { e.preventDefault(); const i = document.getElementById('amec-guide-q') as HTMLInputElement; askGuide(i.value.trim()); });
            // AI assistant for AMEC
            const aiOut = document.getElementById('ai-amec-output');
            document.getElementById('ai-suggest-objectives')?.addEventListener('click', async () => {
                if (!aiOut) return;
                aiOut.innerHTML = '<div class="spinner"></div> Suggesting…';
                try {
                    const summary = report.impact?.objectives?.map((o: any) => `${o.name}: ${o.value ?? 'n/a'} (target ${o.target})`).join('; ') || 'No objectives set';
                    const prompt = `You are a PR measurement adviser following AMEC Barcelona Principles. Based on these current objectives and coverage summary, suggest 2-3 new SMART objectives. Return JSON: { "suggestions": [ { "name": "...", "metric": "volume|positive_share|negative_share|net_sentiment|share_of_voice", "comparator": "atleast|atmost", "target": number, "why": "..." } ] }. Current: ${summary}. Do not invent impact or outcomes.`;
                    const res = await generateJson(prompt);
                    const items = (res.suggestions || []).map((s: any) => `<li><strong>${escapeHtml(s.name)}</strong> — ${escapeHtml(s.metric)} ${s.comparator === 'atmost' ? '≤' : '≥'} ${s.target}<div class="text-secondary">${escapeHtml(s.why || '')}</div></li>`).join('');
                    aiOut.innerHTML = items ? `<ul class="dash-list">${items}</ul><p class="text-secondary" style="margin-top:0.5rem;">${estimateBadge()} Copy any suggestion into the form below.</p>` : '<p>No suggestions returned.</p>';
                } catch (e: any) { aiOut.innerHTML = `<p class="error-message">${escapeHtml(e.message)}</p>`; }
            });
            document.getElementById('ai-draft-narrative')?.addEventListener('click', async () => {
                if (!aiOut) return;
                aiOut.innerHTML = '<div class="spinner"></div> Drafting…';
                try {
                    const chainSummary = (report.chain || []).map((st: any) => `${st.title}: ${st.items?.length || 0} items`).join('; ');
                    const prompt = `Draft a 3-4 sentence plain-language narrative for a PR measurement report following AMEC. Use only these facts: ${chainSummary}. Label any inference as an estimate. Return JSON: { "narrative": "..." }. Do not claim impact without evidence.`;
                    const res = await generateJson(prompt);
                    aiOut.innerHTML = res.narrative ? `<p>${escapeHtml(res.narrative)}</p><p class="text-secondary" style="margin-top:0.5rem;">${estimateBadge()} Edit before use.</p>` : '<p>No narrative returned.</p>';
                } catch (e: any) { aiOut.innerHTML = `<p class="error-message">${escapeHtml(e.message)}</p>`; }
            });
            document.getElementById('measure-load-history')?.addEventListener('click', async (e) => {
                if (repBackfillRunning || !measureClientId) return;
                const btn = e.currentTarget as HTMLButtonElement;
                const prog = document.getElementById('measure-history-progress')!;
                btn.disabled = true; repBackfillRunning = true; repBackfillCancel = false;
                try {
                    const out = await runHistoryBackfill(measureClientId, (m: string, pct?: number) => { prog.innerHTML = `<div>${escapeHtml(m)}</div>${pct !== undefined ? '<progress max="100" value="' + Math.round(pct) + '" style="width:100%;" aria-label="History progress"></progress>' : ''}`; });
                    showToast(`History loaded: ${out.found} new articles.` + (out.failed.length ? ` Some quarters failed (${out.failed.join(', ')}); run it again to retry.` : ''));
                    repBackfillRunning = false;
                    renderMeasureObjectivesView();
                } catch (err: any) {
                    prog.innerHTML = `<p class="error-message" role="alert">${escapeHtml(err.message)}</p>`; btn.disabled = false; repBackfillRunning = false;
                }
            });
            document.getElementById('export-measure-pdf-button')?.addEventListener('click', () => handleGenericPdfExport('measure-export-content', 'export-measure-pdf-button', 'Measurement Report (Barcelona Principles 4.0)', { subtitle: 'Outputs, outcomes and impact', notes: ['Outcomes and organisational impact appear only where your team has entered them, with their date and source: coverage cannot show them.'] }));
            document.querySelectorAll('[data-delete-objective]').forEach(btn => btn.addEventListener('click', async () => {
                const res = await apiFetch(`/api/objectives?id=${encodeURIComponent((btn as HTMLElement).dataset.deleteObjective || '')}`, { method: 'DELETE' });
                if (!res.ok) { const out = await res.json().catch(() => ({})); showToast(out.error || 'Could not delete the objective.', 'error'); return; }
                renderMeasureObjectivesView();
            }));
            // One-click objective templates fill the form (nothing is added until the person presses Add), and the optional fields stay tucked away.
            container.querySelectorAll<HTMLElement>('[data-template]').forEach((b) => b.addEventListener('click', () => {
                const t = OBJECTIVE_TEMPLATES.find((x) => x.id === b.dataset.template);
                if (!t) return;
                const set = (id: string, v: string) => { const el = document.getElementById(id) as HTMLInputElement | null; if (el) el.value = v; };
                set('obj-name', t.name); set('obj-metric', t.metric); set('obj-comparator', t.comparator); set('obj-target', String(t.target)); set('obj-days', String(t.days));
                container.querySelectorAll('[data-template]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
                document.getElementById('obj-add')?.scrollIntoView({ block: 'center' });
            }));
            document.getElementById('obj-more')?.addEventListener('click', (e) => {
                const open = document.getElementById('obj-grid')!.classList.toggle('show-more');
                (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(open));
            });
            container.querySelectorAll<HTMLElement>('[data-ms-go]').forEach((b) => b.addEventListener('click', () => { const el = document.getElementById(b.dataset.msGo!); el?.scrollIntoView({ block: 'center' }); (el as HTMLElement | null)?.focus?.(); }));
            document.getElementById('obj-add')?.addEventListener('click', async () => {
                const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
                const msg = document.getElementById('obj-msg')!;
                const res = await apiFetch('/api/objectives', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: v('obj-name'), metric: v('obj-metric'), comparator: v('obj-comparator'), target: v('obj-target'),
                        days: v('obj-days'), sector: v('obj-sector'), audience: v('obj-audience'), clientId: v('obj-client') || null }),
                });
                const data = await res.json();
                if (data.error) { msg.textContent = data.error; return; }
                renderMeasureObjectivesView();
            });

            setupSnapshots(container);
            if (appState.charts['measureSentiment']) appState.charts['measureSentiment'].destroy();
            const total = mix.Positive + mix.Neutral + mix.Negative;
            const chartEl = document.querySelector('#measure-sentiment-chart');
            if (chartEl && total) {
                appState.charts['measureSentiment'] = new ApexCharts(chartEl, {
                    series: [mix.Positive, mix.Neutral, mix.Negative], labels: ['Positive', 'Neutral', 'Negative'],
                    chart: { type: 'donut', height: 260 }, colors: ['var(--success)', 'var(--warning)', 'var(--danger)'],
                    legend: { position: 'bottom', labels: { colors: 'var(--text-secondary)' } },
                    tooltip: { theme: document.body.classList.contains('dark') ? 'dark' : 'light' },
                });
                appState.charts['measureSentiment'].render();
            } else if (chartEl) {
                chartEl.innerHTML = '<p class="text-secondary">No tagged coverage yet. Pull the feed first.</p>';
            }
        }

        async function renderMeasureMethodologyView() {
            const container = document.getElementById('measure-methodology-view');
            if (!container) return;
            let q: any = null, tr: any = null;
            try { const rep = await (await apiFetch('/api/report?days=90')).json(); q = rep.dataQuality; tr = rep.tagReview; } catch { /* shown as unavailable */ }
            renderReact(container, <Methodology quality={q} tagReview={tr} />);
        }

        // --- DASHBOARD: one-screen Malaysia overview built from real stored coverage ---
        const DASH_NS = (pos: number, neg: number, total: number) => (total ? Math.round(((pos - neg) / total) * 100) : null);

        /**
         * A tiny line chart for a card: the values in order, gaps left as gaps. It is drawn from numbers already on the page and has no scale
         * of its own, so it shows the shape of the last days, not exact values; the values are in its text label for screen readers.
         */
        function sparkline(values: (number | null)[], label: string, tone = ''): string {
            const pts = values.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => p.v !== null);
            if (pts.length < 2) return '';
            const W = 84, H = 28, pad = 3;
            const min = Math.min(...pts.map((p) => p.v)), max = Math.max(...pts.map((p) => p.v));
            const x = (i: number) => pad + (i / (values.length - 1)) * (W - 2 * pad);
            const y = (v: number) => (max === min ? H / 2 : H - pad - ((v - min) / (max - min)) * (H - 2 * pad));
            let path = '', pen = false;
            values.forEach((v, i) => { if (v === null) { pen = false; return; } path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; });
            const last = pts[pts.length - 1];
            return `<svg class="spark${tone ? ` spark--${tone}` : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(label)}"><path d="${path.trim()}"/><circle cx="${x(last.i).toFixed(1)}" cy="${y(last.v).toFixed(1)}" r="2.2"/></svg>`;
        }

        /**
         * The "at a glance" sentences, written from the numbers on this page by rules (no AI model, nothing estimated). Each line is only
         * included when there is enough data behind it: a sector needs at least 10 tagged articles before it is called out for its tone.
         * `ago` formats a unix time as "14 min ago".
         */
        function glanceLines(d: any, now: number, ago: (ts: number) => string): string[] {
            const out: string[] = [];
            const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
            const mix = d.sentimentMix || { Positive: 0, Neutral: 0, Negative: 0 };
            const tagged = mix.Positive + mix.Neutral + mix.Negative;
            const net = DASH_NS(mix.Positive, mix.Negative, tagged);
            const hasPriorDay = !!d.collectingSince && d.collectingSince <= d.generatedAt - 2 * 86400;
            const delta = hasPriorDay && d.articlesPrev24h ? Math.round(((d.articles24h - d.articlesPrev24h) / d.articlesPrev24h) * 100) : null;
            out.push(`${plural(d.articles24h, 'article')} in the last 24 hours${delta === null || delta === 0 ? '' : `, ${Math.abs(delta)}% ${delta > 0 ? 'more' : 'fewer'} than the 24 hours before`}.`);

            if (net !== null) {
                const lean = net > 5 ? 'leans positive' : net < -5 ? 'leans negative' : 'is balanced';
                let line = `Coverage ${lean} over the last 7 days (net sentiment ${net > 0 ? '+' : ''}${net} across ${plural(tagged, 'tagged article')})`;
                const days = (d.trend || []).filter((r: any) => r.n >= 5).map((r: any) => ({ day: r.day, net: DASH_NS(r.pos, r.neg, r.n) as number }));
                if (days.length >= 3) {
                    const worst = days.reduce((a: any, b: any) => (b.net < a.net ? b : a));
                    if (worst.net < net - 10) line += `; the weakest day was ${new Date(worst.day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' })} (${worst.net > 0 ? '+' : ''}${worst.net})`;
                }
                out.push(line + '.');
            }

            const bySector: { [k: string]: { pos: number; neg: number; n: number } } = {};
            (d.sectors || []).forEach((r: any) => {
                if (r.sector === 'Other') return;
                const s = (bySector[r.sector] = bySector[r.sector] || { pos: 0, neg: 0, n: 0 });
                s.n += r.n; if (r.sentiment === 'Positive') s.pos += r.n; else if (r.sentiment === 'Negative') s.neg += r.n;
            });
            const sectors = Object.entries(bySector).map(([name, s]) => ({ name, ...s, net: DASH_NS(s.pos, s.neg, s.n) as number }));
            if (sectors.length) {
                const top = sectors.reduce((a, b) => (b.n > a.n ? b : a));
                out.push(`Most covered sector: ${top.name} (${plural(top.n, 'tagged article')}).`);
                const rated = sectors.filter((s) => s.n >= 10);
                if (rated.length > 1) {
                    const low = rated.reduce((a, b) => (b.net < a.net ? b : a));
                    if (low.net < -5) out.push(`Most negative sector: ${low.name} (net ${low.net} across ${low.n} tagged articles).`);
                }
            }

            const q = d.quality || { total: 0, tagged: 0 };
            if (q.total) out.push(`${Math.round((q.tagged / q.total) * 100)}% of the last 7 days’ articles are AI-tagged${d.lastPull ? `, and the newest collection run was ${ago(d.lastPull)}` : ''}.`);
            return out;
        }

        /** Blocks shaped like the dashboard (lead figure, three figures, trend, headlines) while the numbers load. */
        const dashboardSkeleton = () => `<div role="status" aria-busy="true">
            <span class="sr-only">Loading the dashboard…</span>
            <div class="view-header"><div><div class="skeleton skeleton--title"></div><div class="skeleton skeleton--line skeleton--short"></div></div></div>
            <div class="dash-top"><div class="card kpi kpi--lead"><div class="skeleton skeleton--kpi"></div></div>${'<div class="card kpi"><div class="skeleton skeleton--line skeleton--short"></div><div class="skeleton skeleton--title"></div><div class="skeleton skeleton--line"></div></div>'.repeat(3)}</div>
            <div class="dash-grid">
                <div class="card dash-wide"><div class="card-body"><div class="skeleton skeleton--chart"></div></div></div>
                <div class="card"><div class="card-body">${'<div class="skeleton skeleton--row"></div>'.repeat(3)}</div></div>
            </div></div>`;

        /** The headlines for one region on the dashboard map, shown under the map when its circle is chosen. Only what the regions service returned: up to 4 stored headlines. */
        /** What a region's circle says when it is chosen: its numbers and its latest stored headlines, inside the map's own popup. */
        if (!(window as any).__evdState) { (window as any).__evdState = true;
            const fromRow = (t: HTMLElement) => {
                const s = t.closest<HTMLElement>('[data-evidence-state]'); if (s) { void openEvidenceDrawer({ title: s.dataset.evidenceState + ' coverage', state: s.dataset.evidenceState }); return; }
                const r = t.closest<HTMLElement>('[data-evidence-source]'); if (r && !t.closest('a')) void openEvidenceDrawer({ title: r.dataset.evidenceSource + ': recent headlines', source: r.dataset.evidenceSource, sector: r.dataset.evidenceSector });
            };
            document.addEventListener('click', (e) => fromRow(e.target as HTMLElement));
            document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).matches?.('[data-evidence-source]')) { e.preventDefault(); fromRow(e.target as HTMLElement); } });
        }
        function regionSpotHtml(r: any, net: number | null) {
            const items: any[] = Array.isArray(r.latest) ? r.latest : [];
            return `<strong>${escapeHtml(r.name)}</strong> <button type="button" class="link-button" data-evidence-state="${escapeHtml(r.name)}">See all headlines</button> <span class="text-secondary">${r.total} article${r.total === 1 ? '' : 's'} in the last 7 days${net !== null ? `, net sentiment ${net > 0 ? '+' : ''}${net}` : ''}</span>
                <ul class="dash-list map-spot__list">${items.slice(0, 4).map((i) => `<li>${httpUrl(i.url) !== '#' ? `<a href="${escapeHtml(httpUrl(i.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.title)}</a>` : escapeHtml(i.title)}<div class="text-secondary">${escapeHtml(i.source)}, ${timeAgo(i.publishedAt)}</div></li>`).join('') || '<li class="text-secondary">No stored headlines for this region.</li>'}</ul>`;
        }

        /** Made-up sample text for screens that open on an empty box. Clearly labelled as an example, and about no real person or event. */
        const EXAMPLES: { [k: string]: string[] } = {
            claim: ['A message says a bank will freeze all accounts tomorrow unless customers click a link', 'A post says a popular cooking oil has been recalled nationwide', 'Someone is sharing that a new tax will be charged on every online purchase from next month'],
            integrity: ['Forward this to everyone: the water supply in Klang Valley will be cut for a week starting tonight.', 'BREAKING: a large company is about to collapse and staff have not been paid. Share before it is deleted.'],
            entity: ['Petronas', 'Bank Negara Malaysia', 'Grab Malaysia'],
        };
        const exampleChips = (key: string) => `<div class="examples" data-key="${key}"><span class="text-secondary">Try an example (made-up text):</span> ${(EXAMPLES[key] || []).map((t, i) => `<button type="button" class="link-button" data-ex="${i}">${escapeHtml(t.length > 48 ? t.slice(0, 46) + '…' : t)}</button>`).join(' ')}</div>`;

        /** Keyboard shortcuts, the shortcut help dialog (press ?) and the example chips' click. Set up once. */
        function initShortcuts() {
            if ((window as any).__prvailKeys) return;
            (window as any).__prvailKeys = true;
            const GO: { [k: string]: [string, string] } = { d: ['dashboard-overview-view', 'Dashboard'], c: ['client-coverage-view', 'Client Coverage'], f: ['signal-feed-view', 'Real-Time Feed'], m: ['outreach-contacts-view', 'Media List'], p: ['outreach-pitches-view', 'Pitch Board'], o: ['measure-objectives-view', 'Objectives & Report'] };
            const typing = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)); };
            let lastFocus: HTMLElement | null = null;
            const open = () => {
                let ov = document.getElementById('shortcuts-overlay');
                if (!ov) {
                    const rows: [string, string][] = [['<kbd>Ctrl</kbd> + <kbd>K</kbd>', 'Search and jump to any screen'], ['<kbd>?</kbd>', 'Show this list'], ['<kbd>[</kbd>', 'Collapse or expand the menu'], ...Object.entries(GO).map(([k, v]) => [`<kbd>g</kbd> then <kbd>${k}</kbd>`, 'Go to ' + v[1]] as [string, string]), ['<kbd>Esc</kbd>', 'Close a dialog']];
                    ov = document.createElement('div');
                    ov.id = 'shortcuts-overlay'; ov.className = 'modal-overlay';
                    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title"><h3 id="shortcuts-title">Keyboard shortcuts</h3><table class="table"><tbody>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${escapeHtml(b)}</td></tr>`).join('')}</tbody></table><p class="text-secondary">Shortcuts work when you are not typing in a box.</p><button type="button" class="btn btn-primary" id="shortcuts-close">Close</button></div>`;
                    document.body.appendChild(ov);
                    const close = () => { ov!.classList.remove('visible'); lastFocus?.focus(); };
                    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
                    ov.querySelector('#shortcuts-close')!.addEventListener('click', close);
                    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov!.classList.contains('visible')) close(); });
                }
                lastFocus = document.activeElement as HTMLElement | null;
                ov.classList.add('visible');
                (ov.querySelector('#shortcuts-close') as HTMLElement).focus();
            };
            let armed = 0;
            document.addEventListener('keydown', (e) => {
                if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || !authState.user) return;
                if (e.key === '?') { e.preventDefault(); open(); return; }
                if (e.key === '[') { document.getElementById('nav-toggle')?.click(); return; }
                const k = e.key.toLowerCase();
                if (armed && Date.now() - armed < 1500 && GO[k]) { e.preventDefault(); armed = 0; document.querySelector<HTMLElement>(`.sub-nav-item[data-view="${GO[k][0]}"]`)?.click(); return; }
                armed = k === 'g' ? Date.now() : 0;
            });
            document.addEventListener('click', (e) => {
                const t = e.target as HTMLElement;
                if (t.closest('#open-shortcuts')) { open(); return; }
                const b = t.closest('.examples [data-ex]') as HTMLElement | null;
                if (!b) return;
                const text = (EXAMPLES[b.closest('.examples')?.getAttribute('data-key') || ''] || [])[Number(b.dataset.ex)];
                const field = b.closest('.card')?.querySelector('textarea, input.coverage-input') as HTMLInputElement | HTMLTextAreaElement | null;
                if (text && field) { field.value = text; field.focus(); }
            });
        }

        async function renderDashboardView() {
            const container = document.getElementById('dashboard-overview-view');
            if (!container) return;
            container.innerHTML = dashboardSkeleton();
            let d: any;
            try {
                const res = await apiFetch('/api/overview');
                d = await res.json();
                if (d.error) throw new Error(d.error);
                if (!d.sentimentMix || !d.quality || !d.objectives || !Array.isArray(d.latest)) throw new Error('The dashboard data came back incomplete. Try again in a moment.');
            } catch (e: any) {
                container.innerHTML = stateError('load the dashboard', e);
                document.getElementById('state-retry')?.addEventListener('click', () => renderDashboardView());
                return;
            }

            const mix = d.sentimentMix;
            const tagged = mix.Positive + mix.Neutral + mix.Negative;
            const net = DASH_NS(mix.Positive, mix.Negative, tagged);
            // Only compare with the previous day once we have collected for two full days; before that it is not a fair comparison.
            const hasPriorDay = !!d.collectingSince && d.collectingSince <= d.generatedAt - 2 * 86400;
            const delta = hasPriorDay && d.articlesPrev24h ? Math.round(((d.articles24h - d.articlesPrev24h) / d.articlesPrev24h) * 100) : null;

            // Sector roll-up (top 8 by volume)
            const sectorMap: { [k: string]: { pos: number; neu: number; neg: number } } = {};
            d.sectors.forEach((r: any) => {
                const s = (sectorMap[r.sector] = sectorMap[r.sector] || { pos: 0, neu: 0, neg: 0 });
                if (r.sentiment === 'Positive') s.pos += r.n; else if (r.sentiment === 'Negative') s.neg += r.n; else s.neu += r.n;
            });
            const sectorRows = Object.keys(sectorMap).map(name => ({ name, ...sectorMap[name], total: sectorMap[name].pos + sectorMap[name].neu + sectorMap[name].neg }))
                .sort((a, b) => b.total - a.total).slice(0, 8);
            // "Other" is general news (crime, sport, weather). It usually outnumbers every named sector and squashes their bars, so the chart
            // and the Top sector tile show named sectors only and say how many "Other" articles were left out.
            const namedSectors = Object.keys(sectorMap).filter((n) => n !== 'Other').map(name => ({ name, ...sectorMap[name], total: sectorMap[name].pos + sectorMap[name].neu + sectorMap[name].neg }))
                .sort((a, b) => b.total - a.total).slice(0, 8);
            const otherCount = sectorMap.Other ? sectorMap.Other.pos + sectorMap.Other.neu + sectorMap.Other.neg : 0;

            const stale = !d.lastPull || (Date.now() / 1000 - d.lastPull) > 3600;

            const trendN = d.trendDays || 7, nowTs = Math.floor(Date.now() / 1000);
            const dayKeys = Array.from({ length: trendN }, (_, i) => new Date((nowTs - (trendN - 1 - i) * 86400) * 1000).toISOString().slice(0, 10));
            const rowsByDay = new Map<string, any>((d.trend || []).map((r: any) => [r.day, r]));
            const dailyArticles = dayKeys.map((k) => (rowsByDay.get(k) || {}).n || 0);
            const dailyNet = dayKeys.map((k) => { const r = rowsByDay.get(k); return r && r.n ? DASH_NS(r.pos, r.neg, r.n) : null; });
            const sparkArticles = sparkline(dailyArticles, `Articles per day over the last ${trendN} days: ${dailyArticles.join(', ')}`);
            const sparkNet = sparkline(dailyNet, `Net sentiment per day over the last ${trendN} days: ${dailyNet.map((v) => (v === null ? 'no coverage' : v)).join(', ')}`, net === null ? '' : net > 5 ? 'good' : net < -5 ? 'bad' : '');
            const share = (n: number) => (tagged ? Math.round((n / tagged) * 100) : 0);
            const mixParts: [string, string, number][] = [['Positive', 'pos', mix.Positive], ['Neutral', 'neu', mix.Neutral], ['Negative', 'neg', mix.Negative]];
            // the language of a headline, read from its characters and a few Malay function words, so the pills can filter by it
            const MALAY = /\b(dan|yang|untuk|dengan|dalam|akan|tidak|kepada|oleh|pada|ini|itu|kata|kerajaan|mahkamah|polis|banjir|bagi|lebih|selepas|negara|projek|ahli)\b/gi;
            const headlineLang = (t: string) => /[\u4e00-\u9fff]/.test(t) ? 'zh' : /[\u0B80-\u0BFF]/.test(t) ? 'ta' : ((String(t).match(MALAY) || []).length >= 2 ? 'ms' : 'en');
            const hideOther = (() => { try { return localStorage.getItem('prvail.dash.hideOther') === '1'; } catch { return false; } })();
            const headlineHtml = (hide: boolean) => d.latest.filter((i: any) => !hide || i.sector !== 'Other').slice(0, 10).map((i: any) => `
                <li class="dash-headline" data-sent="${escapeHtml(String(i.sentiment || ''))}" data-lang="${headlineLang(i.title)}" style="display:flex;gap:0.75rem;align-items:flex-start;">
                    ${i.imageUrl ? `<img src="${escapeHtml(i.imageUrl)}" alt="" width="64" height="48" style="width:64px;height:48px;object-fit:cover;border-radius:4px;flex-shrink:0;background:var(--surface-light);" loading="lazy" decoding="async" class="media-fallback-img" data-fallback-source="${escapeHtml(String(i.source || ''))}"  />` : ''}
                    <div style="flex:1;min-width:0;">
                    <a href="${escapeHtml(i.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.title)}</a>
                    <div class="dash-headline__meta text-secondary">${outletMark(i.source)} <time datetime="${new Date(i.publishedAt * 1000).toISOString()}" title="${escapeHtml(stampOf(i.publishedAt))}">${timeAgo(i.publishedAt)} · ${escapeHtml(clockOf(i.publishedAt))}</time>${i.sector ? ', ' + escapeHtml(i.sector) : ''}${i.sentiment ? ` <span class="sentiment-tag sentiment-tag--${escapeHtml(i.sentiment.toLowerCase())}">${escapeHtml(i.sentiment)}</span>` : ''}${i.duplicates ? ` <span class="text-secondary">Also in ${i.duplicates} other outlet${i.duplicates === 1 ? '' : 's'}</span>` : ''}</div>
                    ${headlineActions(i.title, i.url)}</div>
                </li>`).join('');

            // The status line is rules over the numbers on this page, not an AI opinion: favourable, stable or needs attention.
            const negShare = tagged ? mix.Negative / tagged : 0;
            const status = net === null
                ? { k: 'collecting', label: 'Collecting data' }
                : (net <= -15 || negShare >= 0.4) ? { k: 'watch', label: 'Needs attention' }
                : (net >= 15 && negShare < 0.25) ? { k: 'good', label: 'Favourable' } : { k: 'stable', label: 'Stable' };
            const heroLine = net === null
                ? 'There are not enough tagged articles yet to judge the tone of coverage. News is collected automatically every 5 minutes, so this fills in shortly.'
                : `Coverage ${net > 5 ? 'leans positive' : net < -5 ? 'leans negative' : 'is balanced'} (net sentiment ${net > 0 ? '+' : ''}${net} across ${tagged} tagged articles in the last 7 days). ${d.articles24h} article${d.articles24h === 1 ? '' : 's'} in the last 24 hours${delta === null || delta === 0 ? '' : `, ${Math.abs(delta)}% ${delta > 0 ? 'more' : 'fewer'} than the 24 hours before`}.${d.objectives.total ? ` ${d.objectives.met} of ${d.objectives.total} objectives met.` : ''}`;
            const watch = d.latest.filter((i: any) => i.sentiment === 'Negative').slice(0, 4);
            const watchHtml = watch.length ? watch.map((i: any) => `
                <li class="dash-headline" data-sent="${escapeHtml(String(i.sentiment || ''))}" data-lang="${headlineLang(i.title)}">
                    <a href="${escapeHtml(i.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.title)}</a>
                    <div class="dash-headline__meta text-secondary">${outletMark(i.source)} ${timeAgo(i.publishedAt)}${i.sector ? ', ' + escapeHtml(i.sector) : ''}</div>
                    ${headlineActions(i.title, i.url)}</li>`).join('') : '<li class="text-secondary">No negative headlines among the latest articles.</li>';
            // An alert when today's coverage turns negative: a rule over today's tagged articles, compared with the days before. It is shown on this
            // page only (the webhook event "sentiment.alert" is the way to send it out of the app). Hidden for the rest of the day once dismissed.
            const alertToday = dayKeys[dayKeys.length - 1];
            const alertRow: any = rowsByDay.get(alertToday);
            const alertPrior = dayKeys.slice(0, -1).map((k) => rowsByDay.get(k)).filter((r: any) => r && r.n);
            const alertPriorN = alertPrior.reduce((a: number, r: any) => a + r.n, 0), alertPriorNeg = alertPrior.reduce((a: number, r: any) => a + r.neg, 0);
            const alertPriorShare = alertPriorN >= 20 ? alertPriorNeg / alertPriorN : null;
            const alertShare = alertRow && alertRow.n >= 10 ? alertRow.neg / alertRow.n : null;
            let alertMsg = '';
            if (alertShare !== null) {
                if (alertShare >= 0.5) alertMsg = `Negative coverage is high today: ${alertRow.neg} of ${alertRow.n} tagged articles are negative.`;
                else if (alertPriorShare !== null && alertShare - alertPriorShare >= 0.15) alertMsg = `Negative coverage is up today: ${Math.round(alertShare * 100)}% of tagged articles, against ${Math.round(alertPriorShare * 100)}% over the days before.`;
            }
            const alertDismissed = (() => { try { return localStorage.getItem('prvail.dash.alert') === alertToday; } catch { return false; } })();
            const alertHtml = alertMsg && !alertDismissed
                ? `<div class="dash-alert" role="alert" data-no-pdf><span><strong>${escapeHtml(alertMsg)}</strong> <a href="#" id="dash-alert-go">See the stories</a><br><span class="text-secondary">A rule over AI-tagged articles, which can be wrong. Day counted in UTC.</span></span><button type="button" class="link-button" id="dash-alert-dismiss">Dismiss for today</button></div>`
                : '';
            const socialClient = appState.currentClient;
            const startSteps = [
                { done: (appState.clients || []).length > 0, text: 'Add your first client', hint: 'The people or brands you monitor.', go: 'clients-view', cta: 'Add a client' },
                { done: d.quality.total > 0, text: 'Wait for the first news', hint: 'The app collects Malaysian coverage by itself every 5 minutes, so the numbers below fill in.', go: '', cta: 'Check now' },
                { done: d.objectives.total > 0, text: 'Set a measurable objective', hint: 'So the briefing can say whether you are on track.', go: 'measure-objectives-view', cta: 'Set an objective' },
            ];
            const headlines = headlineHtml(hideOther);
            // Every number on this page stands on coverage a person can read. `openEvidence` opens the feed showing exactly that coverage:
            // the dashboard counts national news, so the client's home state is cleared, and the channel is set back to news.
            const openEvidence = (e: { sentiment?: string; sector?: string }) => {
                void openEvidenceDrawer({ title: [e.sentiment, e.sector].filter(Boolean).join(' · ') + (e.sentiment || e.sector ? ' coverage' : 'Newest coverage'), sector: e.sector, sentiment: e.sentiment, onMonitor: () => goFeedEvidence(e) });
            };
            const goFeedEvidence = (e: { sentiment?: string; sector?: string }) => {
                feedChannel = 'news';
                feedFilters.sector = e.sector || '';
                feedFilters.sentiment = e.sentiment || '';
                feedFilters.audience = ''; feedFilters.risk = '';
                feedFilters.state = ''; feedStateTouched = true; // the figures above are national, so the evidence must be too
                switchView('signal-feed-view');
            };
            // The page itself is a React 19 component (src/dashboard/BriefingDashboard.tsx, Tailwind classes). It is rendered synchronously, so
            // the charts, map and buttons below find their elements by id straight after this line, as they did with the old HTML template.
            // Values are passed raw: React escapes text itself. Only the *Html props are ready-made HTML, built above with escapeHtml.
            // A spike: the busiest day of the window, when it had at least twice the median day and 20 or more articles. With no history yet
            // (a median of 0) nothing is called a spike, because there is no "usual" to compare with.
            const spikeIdx = (() => {
                const sorted = [...dailyArticles].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
                const max = Math.max(...dailyArticles), i = dailyArticles.indexOf(max);
                return median > 0 && max >= 20 && max >= 2 * median ? i : -1;
            })();
            const spikeMedian = [...dailyArticles].sort((a, b) => a - b)[Math.floor(dailyArticles.length / 2)];
            const spikeLabel = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
            const spikeObj = spikeIdx >= 0 ? { label: spikeLabel(dayKeys[spikeIdx]), n: dailyArticles[spikeIdx], ratio: Math.round((dailyArticles[spikeIdx] / spikeMedian) * 10) / 10 } : null;
            const briefingActions = actionsFor({
                tagged, net, negShare, todayAlert: alertDismissed ? '' : alertMsg, negativeLatest: watch.length,
                sectors: namedSectors.map((r) => ({ name: r.name, pos: r.pos, neg: r.neg, total: r.total })),
                spike: spikeObj, objectives: { total: d.objectives.total, met: d.objectives.met, behind: d.objectives.behind || 0 },
                stale: !!(stale && d.quality.total),
            });
            const briefing: BriefingProps = {
                orgName: authState.org ? authState.org.name : '', updatedAgo: d.lastPull ? timeAgo(d.lastPull) : '',
                staleNote: stale && d.quality.total ? 'The newest articles are more than an hour old. News is collected automatically every 5 minutes, so a gap this long usually means a source is down.' : '',
                noData: !d.quality.total, alertHtml,
                status: { k: status.k, label: status.label }, heroLine,
                stamp: `${new Date().toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' })} MYT`,
                lead: {
                    value: net === null ? '—' : (net > 0 ? '+' : '') + net, tone: net === null ? '' : net > 5 ? 'good' : net < -5 ? 'bad' : '',
                    sub: tagged ? `Positive minus negative, across ${tagged} tagged articles` : 'No tagged articles yet', sparkHtml: sparkNet, tagged,
                    evidence: { label: 'See the tagged coverage' },
                    mix: mixParts.map(([l, k, n]) => ({ label: l, key: k as 'pos' | 'neu' | 'neg', n, pct: share(n) })),
                },
                kpis: [
                    { label: 'Articles in the last 24 hours', value: String(d.articles24h), icon: 'stack', sparkHtml: sparkArticles,
                        sub: delta === null ? 'Comparison starts after 2 days of data' : `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}% against the 24 hours before`,
                        detail: 'Articles published in the last 24 hours, compared with the 24 hours before.', evidence: { label: 'See the newest coverage' } },
                    { label: 'Negative share', value: tagged ? Math.round((mix.Negative / tagged) * 100) + '%' : '—', icon: 'alert', tone: mix.Negative > mix.Positive ? 'bad' : '',
                        sub: tagged ? `${mix.Negative} of ${tagged} tagged articles` : 'of tagged articles', detail: 'Share of tagged articles marked Negative. Tags are AI estimates from headlines.', attentionHtml: watchHtml, evidence: { label: 'See the negative coverage', sentiment: 'Negative' } },
                    { label: 'Top sector', value: namedSectors[0] ? namedSectors[0].name : '—', text: true, icon: 'bars',
                        sub: namedSectors[0] ? `${namedSectors[0].total} tagged articles` : 'No data yet',
                        sectors: namedSectors.slice(0, 3).map((s) => ({ name: s.name, total: s.total, pct: tagged ? Math.round((s.total / tagged) * 100) : 0 })),
                        detail: namedSectors[0] ? 'Most covered named sector this week. General news tagged “Other” is left out.' : 'Pull coverage to see sector distribution.',
                        evidence: namedSectors[0] ? { label: `See ${namedSectors[0].name} coverage`, sector: namedSectors[0].name } : undefined },
                ],
                watchHtml, otherCount,
                headlinesHtml: headlines, hideOther, estimateBadgeHtml: estimateBadge(), verifiedBadgeHtml: verifiedBadge(),
                socialClientName: socialClient ? socialClient.name : null,
                taggedPct: d.quality.total ? Math.round((d.quality.tagged / d.quality.total) * 100) : 0,
                sourcesText: d.sources.map((s: any) => `${s.source} (${s.n})`).join(', '),
                spike: spikeObj,
                sovClientName: socialClient ? socialClient.name : null,
                onEvidence: openEvidence,
                actions: briefingActions,
                // a line's button: the coverage behind it, another screen, or a re-read of what is stored
                onAction: (a: Action) => {
                    if (a.target.kind === 'coverage') openEvidence({ sentiment: a.target.sentiment, sector: a.target.sector });
                    else if (a.target.kind === 'view') switchView(a.target.view);
                    else void renderDashboardView();
                },
                onWeekly: () => { switchView('client-coverage-view'); let n = 0; const go = () => { const b = document.getElementById('cc-weekly') as HTMLButtonElement | null; if (b) b.click(); else if (++n < 40) setTimeout(go, 250); }; setTimeout(go, 250); },
                onClientLink: () => { void shareClientLink(); },
                startSteps, onStartGo: (view: string) => { if (view) switchView(view); else void renderDashboardView(); },
            };
            renderReact(container, <BriefingDashboard {...briefing} />);

            // Share of voice: the selected client against the competitors in its watchlist, from the same route as Client Coverage.
            (async () => {
                const box = document.getElementById('dash-sov-body');
                if (!box || !socialClient) return;
                const sovKey = 'prvail.dash.sovDismissed';
                const card = box.closest('section') as HTMLElement | null;
                try { if (localStorage.getItem(sovKey) === '1' && card) card.hidden = true; } catch { /* the banner just shows */ }
                const goCoverage = (text: string) => {
                    box.classList.add('sov-empty');
                    box.innerHTML = `<p class="m-0 text-slate-600 app-dark:text-slate-300">${text}</p><button type="button" class="text-sm font-semibold text-slate-700 underline underline-offset-2 app-dark:text-slate-200" data-sov-go>+ Add competitors</button><button type="button" class="text-sm text-slate-500" data-sov-dismiss aria-label="Dismiss this banner">Dismiss</button>`;
                    box.querySelector('[data-sov-go]')?.addEventListener('click', () => switchView('client-coverage-view'));
                    box.querySelector('[data-sov-dismiss]')?.addEventListener('click', () => { if (card) card.hidden = true; try { localStorage.setItem(sovKey, '1'); } catch { /* it comes back next visit */ } });
                };
                try {
                    const r = await readApiJson(await apiFetch(`/api/client-coverage?clientId=${encodeURIComponent(socialClient.id)}&days=7`));
                    if (r.error) throw new Error(r.error);
                    if (!r.watchlist) return goCoverage(`Set up ${escapeHtml(socialClient.name)}'s watchlist to measure its share of voice.`);
                    const voice: any[] = (r.coverage && r.coverage.shareOfVoice) || [];
                    if (voice.length < 2) return goCoverage('Add competitors to this client’s watchlist to compare share of voice.');
                    const total = voice.reduce((a, v) => a + (v.mentions || 0), 0);
                    if (!total) { box.innerHTML = '<p class="m-0 text-slate-500">No mentions of this client or its competitors in the last 7 days.</p>'; return; }
                    const rows = [...voice].sort((a, b) => b.mentions - a.mentions);
                    box.innerHTML = `<ul class="m-0 flex list-none flex-col gap-2.5 p-0">${rows.map((v) => {
                        const pct = Math.round((v.mentions / total) * 1000) / 10;
                        return `<li><div class="flex items-baseline justify-between gap-3 text-sm"><span class="truncate ${v.isClient ? 'font-semibold text-slate-900 app-dark:text-slate-50' : 'text-slate-600 app-dark:text-slate-300'}">${escapeHtml(v.isClient ? socialClient.name : v.name)}</span><span class="shrink-0 tabular-nums text-slate-600 app-dark:text-slate-300">${pct}% <span class="text-slate-400">(${v.mentions})</span></span></div>`
                            + `<div class="mt-1 h-2 rounded-full bg-slate-100 app-dark:bg-slate-800"><div class="h-2 rounded-full ${v.isClient ? 'bg-amber-500' : 'bg-slate-400 app-dark:bg-slate-500'}" style="width:${Math.max(2, pct)}%"></div></div></li>`;
                    }).join('')}</ul><p class="mt-3 mb-0 text-xs text-slate-500 app-dark:text-slate-400">Share of mentions in stored news and social posts. Reach is not counted: audience figures for Malaysian outlets are not available.</p>`;
                } catch (e: any) { box.innerHTML = `<p class="m-0 text-slate-500">Share of voice could not be loaded: ${escapeHtml(e.message || 'try again')}</p>`; }
            })();

            // ---- Live alerts (LIVE_ALERTS=on; docs/LIVE-ALERTS.md) ----
            // New Negative or risk-flagged coverage of a client, recorded within minutes from the K2 stream (/api/alerts). Hidden when the
            // feature is off or there is nothing in the last 7 days, so the card looks exactly as before.
            (async () => {
                const box = document.getElementById('dash-live-alerts');
                if (!box) return;
                try {
                    const r = await apiFetch('/api/alerts');
                    const j = await r.json();
                    if (!j || !j.enabled || !Array.isArray(j.alerts) || !j.alerts.length) return;
                    const why = (a: any) => String(a.reason).split('+').map((p) => ({ negative: 'Negative', risk: 'Risk flag', '3r': '3R issue (race, religion or royalty)' } as { [k: string]: string })[p] || p).join(', ');
                    const link = (a: any) => /^https?:\/\//i.test(String(a.url || '')) ? `<a href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.title)}</a>` : escapeHtml(a.title);
                    box.innerHTML = `<div class="live-alerts__head"><span class="badge badge-error">Live alerts ${j.alerts.length}</span><span class="text-secondary">last 7 days</span></div>
                        <ul class="dash-list">${j.alerts.slice(0, 5).map((a: any) => `<li class="dash-headline live-alerts__item">${link(a)}
                        <div class="dash-headline__meta text-secondary">${escapeHtml(a.client.name)} · ${why(a)} · ${escapeHtml(a.source || '')} · alerted ${timeAgo(a.createdAt)}</div></li>`).join('')}</ul>`;
                    box.hidden = false;
                } catch { /* live alerts are an extra: the card works without them */ }
            })();
            // ---- end live alerts ----

            // The briefing re-reads the stored coverage every 5 minutes while it is open, in step with the app's own collection. There is nothing to press.
            if ((appState as any).dashRefreshId) clearInterval((appState as any).dashRefreshId);
            (appState as any).dashRefreshId = setInterval(() => {
                const view = document.getElementById('dashboard-overview-view');
                if (!view || view.classList.contains('view-hidden') || document.hidden) return;
                void renderDashboardView();
            }, 300000);
            // Topics of the day: recurring words and phrases counted from the last 24 hours of headlines (/api/topics). Choosing one searches the stored coverage for it.
            (async () => {
                const body = document.getElementById('dash-topics-body');
                if (!body) return;
                try {
                    const t = await readApiJson(await apiFetch('/api/topics?hours=24'));
                    if (t.error) throw new Error(t.error);
                    const topics: any[] = Array.isArray(t.topics) ? t.topics.slice(0, 18) : [];
                    if (topics.length < 3) { body.innerHTML = '<p class="text-secondary">Not enough headlines in the last 24 hours to pick out topics yet.</p>'; return; }
                    const counts = topics.map((x) => x.n), lo = Math.min(...counts), hi = Math.max(...counts);
                    const bySize = [...topics].sort((a, b) => b.n - a.n), order: any[] = [];
                    const rankOf = new Map<any, number>(bySize.map((x, k) => [x, k])); // the most mentioned word is red, then orange, amber, green, teal, blue, indigo and violet
                    while (bySize.length) { order.push(bySize.shift()); if (bySize.length) order.push(bySize.pop()); } // big and small alternate, so the cloud reads as scattered
                    body.innerHTML = order.map((x, i) => {
                        const size = 0.85 + 0.95 * ((x.n - lo) / Math.max(1, hi - lo));
                        const tone = (x.net === null ? '' : x.net >= 0.2 ? ' topic--pos' : x.net <= -0.2 ? ' topic--neg topic--alert' : '') + (x.n >= lo + 0.6 * (hi - lo) ? ' topic--hot' : '');
                        const tip = `${x.n} headline${x.n === 1 ? '' : 's'}${x.net === null ? '' : ', average tone ' + (x.net > 0 ? '+' : '') + Math.round(x.net * 100)}`;
                        const rank = rankOf.get(x) || 0, hue = rank === 0 ? 0 : 1 + ((rank - 1) % 7);
                        return `<button type="button" class="topic${tone} topic--c${hue}" style="font-size:${size.toFixed(2)}rem;--t:${(5 + (i % 5) * 1.3).toFixed(1)}s;--d:-${((i * 1.7) % 6).toFixed(1)}s" data-term="${escapeHtml(x.term)}" title="${escapeHtml(tip)}">${escapeHtml(x.term)}<span class="sr-only">, ${escapeHtml(tip)}</span></button>`;
                    }).join('');
                    body.querySelectorAll<HTMLElement>('.topic').forEach((b) => b.addEventListener('click', () => { entitySearchPrefill = b.dataset.term || ''; switchView('duediligence-vetting-view'); }));
                } catch (e: any) { body.innerHTML = `<p class="text-secondary">Topics could not be loaded: ${escapeHtml(e.message || 'try again')}</p>`; }
            })();
            document.getElementById('dash-alert-go')?.addEventListener('click', (e) => { e.preventDefault(); container.querySelector('.dash-attention')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
            document.getElementById('dash-alert-dismiss')?.addEventListener('click', () => { try { localStorage.setItem('prvail.dash.alert', alertToday); } catch { /* the choice just is not remembered */ } container.querySelector('.dash-alert')?.remove(); });
            // Export PDF builds a written report from the data (report-briefing.ts): text, tables and drawn charts, not a picture of the screen.
            document.getElementById('dash-export-pdf')?.addEventListener('click', async (ev) => {
                const btn = ev.currentTarget as HTMLButtonElement, label = btn.innerHTML;
                if (typeof jspdf === 'undefined') { showToast('The PDF tool has not loaded yet. Try again in a moment.', 'error'); return; }
                btn.disabled = true; btn.innerHTML = '<div class="spinner"></div> Building report...';
                try {
                    const now = new Date(), fmt = (k: string) => new Date(k + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
                    const summaryText = (() => { const p = document.querySelector('#dash-ai-summary p'); const t = (p?.textContent || '').trim(); return /^(Loading|No summary|Summary unavailable)/i.test(t) ? '' : t; })();
                    const sign = (v: number | null) => (v === null ? '—' : (v > 0 ? '+' : '') + v);
                    const model: BriefingModel = {
                        org: authState.org?.name || '', client: appState.currentClient?.name || '', reference: reportReference(now), generated: formatStamp(now),
                        periodLabel: `${fmt(dayKeys[0])} to ${fmt(dayKeys[dayKeys.length - 1])} ${dayKeys[dayKeys.length - 1].slice(0, 4)}`,
                        status: { k: status.k, label: status.label }, heroLine, glance: glanceLines(d, nowTs, timeAgo),
                        kpis: [
                            { label: 'Net sentiment, last 7 days', value: sign(net), sub: tagged ? `Positive minus negative, ${tagged} tagged articles` : 'No tagged articles yet', tone: net === null ? '' : net > 5 ? 'good' : net < -5 ? 'bad' : '' },
                            { label: 'Articles, last 24 hours', value: String(d.articles24h), sub: delta === null ? 'Comparison starts after 2 days of data' : `${delta >= 0 ? '+' : ''}${delta}% against the 24 hours before` },
                            { label: 'Objectives met', value: d.objectives.total ? `${d.objectives.met} of ${d.objectives.total}` : '—', sub: d.objectives.total ? (d.objectives.behind ? `${d.objectives.behind} behind target` : 'None behind target') : 'No objectives set yet' },
                            { label: 'Negative share', value: tagged ? `${Math.round((mix.Negative / tagged) * 100)}%` : '—', sub: 'of tagged articles', tone: mix.Negative > mix.Positive ? 'bad' : '' },
                        ],
                        mix: { Positive: mix.Positive, Neutral: mix.Neutral, Negative: mix.Negative },
                        days: dayKeys.map((k, i) => ({ label: fmt(k), n: dailyArticles[i], net: dailyNet[i] })),
                        sectors: sectorRows, outlets: (d.sources || []).slice(0, 8).map((s: any) => ({ name: s.source, n: s.n })),
                        watch: d.latest.filter((i: any) => i.sentiment === 'Negative').slice(0, 6), latest: d.latest.slice(0, 10), aiSummary: summaryText,
                        taggedShare: d.quality.total ? Math.round((d.quality.tagged / d.quality.total) * 100) : null,
                        notes: ['The status line is a rule over the numbers in this report (net sentiment and the share of negative articles). It is not an AI opinion.'],
                    };
                    buildBriefingPdf(jspdf.jsPDF, model).save(reportFileName('Executive Briefing', model.client, now));
                    showToast('Report downloaded.');
                } catch (e: any) { console.error('briefing pdf', e); showToast('Could not build the report: ' + (e?.message || 'try again'), 'error'); }
                finally { btn.disabled = false; btn.innerHTML = label; }
            });
            document.getElementById('dash-social-go')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement, out = document.getElementById('dash-social-body')!;
                if (!socialClient) return;
                btn.disabled = true;
                out.insertAdjacentHTML('beforeend', '<div class="spinner" id="dash-social-spin"></div>');
                try {
                    const sp = await readApiJson(await apiFetch(`/api/social-pulse?clientId=${encodeURIComponent(socialClient.id)}`));
                    if (sp.error) throw new Error(sp.error + (sp.hint ? ' ' + sp.hint : ''));
                    const n = (v: number | null) => v === null || v === undefined ? '—' : v.toLocaleString('en-GB');
                    out.innerHTML = !sp.available
                        ? `<p><strong>No social data found for “${escapeHtml(sp.term)}”.</strong> It is not tracked worldwide, or too small to show. That says nothing about local news coverage.</p>`
                        : `<div class="dash-social__stats"><div><span>Mentions (24h)</span><strong>${n(sp.mentions)}</strong></div><div><span>Engagements (24h)</span><strong>${n(sp.interactions)}</strong></div><div><span>Creators</span><strong>${n(sp.contributors)}</strong></div><div><span>Mood</span><strong>${sp.sentiment === null ? '—' : sp.sentiment + '%'}</strong></div></div>
                           ${(sp.byNetwork || []).length ? `<ul class="pf-flags">${sp.byNetwork.map((x: any) => `<li class="pf-flag">${escapeHtml(x.network)} ${n(x.n)}</li>`).join('')}</ul>` : ''}
                           <p class="text-secondary" style="font-size:0.8rem;margin-bottom:0;">For “${escapeHtml(sp.term)}”${sp.cached ? ', reused from a check in the last 30 minutes' : ''}. Worldwide data, so check it is really about this client.</p>`;
                } catch (err: any) {
                    document.getElementById('dash-social-spin')?.remove();
                    out.insertAdjacentHTML('beforeend', `<p class="error-message">${escapeHtml(err.message || 'Could not load social buzz.')}</p>`);
                    btn.disabled = false;
                }
            });
            // KPI cards that carry a data-goto jump to another view (keyboard-operable).
            // The briefing's own tiles open their evidence (see `openEvidence` above); these handlers are for the other screens' tiles,
            // which still show their explanation in place.
            container.querySelectorAll<HTMLElement>('.kpi--alive:not([data-evidence])').forEach(card => {
                card.addEventListener('click', (e) => {
                    if ((e.target as HTMLElement).closest('[data-goto]')) return;
                    const detail = card.querySelector('.kpi__detail') as HTMLElement;
                    if (detail) detail.hidden = !detail.hidden;
                });
            });
            container.querySelectorAll<HTMLElement>('.kpi--link[data-goto]').forEach(card => {
                const go = () => switchView(card.dataset.goto!);
                card.addEventListener('click', go);
                card.addEventListener('keydown', (e) => { const k = (e as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { e.preventDefault(); go(); } });
            });
            wireHeadlineActions(container);
            document.getElementById('dash-hide-other')?.addEventListener('change', (e) => {
                const hide = (e.target as HTMLInputElement).checked;
                try { localStorage.setItem('prvail.dash.hideOther', hide ? '1' : '0'); } catch { /* the choice just is not remembered */ }
                const list = container.querySelector('.dash-headlines .dash-list');
                (container as any).__paintVoices?.(hide);
                if (list) { list.innerHTML = headlineHtml(hide) || `<li class="text-secondary">${hide && d.latest.length ? 'Every headline here is tagged Other. Turn the filter off to see them.' : 'Nothing yet.'}</li>`; wireHeadlineActions(container); }
            });

            const theme = document.body.classList.contains('dark') ? 'dark' : 'light';
            const axisColor = themeColor('--text-secondary', theme === 'dark' ? '#b0b3b8' : '#565e65');
            const axisStyle = { labels: { style: { colors: axisColor } } };
            const wholeNumber = (v: number) => String(Math.round(v));
            const make = (key: string, sel: string, opts: any) => {
                if (appState.charts[key]) appState.charts[key].destroy();
                const el = document.querySelector(sel);
                if (!el) return;
                appState.charts[key] = new ApexCharts(el, { ...opts, tooltip: { theme, ...(opts.tooltip || {}) }, grid: { borderColor: 'var(--border-color)', ...(opts.grid || {}) } });
                appState.charts[key].render();
            };
            const emptyNote = (sel: string, text: string) => { const el = document.querySelector(sel); if (el) el.innerHTML = `<p class="text-secondary">${text}</p>`; };
            // One palette for the dashboard charts, checked with the dataviz validator (colour-blind separation ≥ 8, contrast ≥ 3:1) in both
            // modes. Sentiment is diverging: teal and vermilion poles with a grey midpoint. Green against red failed for deuteranopia (ΔE 5).
            const isDark = theme === 'dark';
            const PAL = {
                pos: '#10B981', neu: '#94A3B8', neg: '#EF4444', // fixed meanings everywhere: emerald is positive, slate is neutral, coral is negative
                volume: isDark ? '#94A3B8' : '#334155', // volume that is not sentiment (outlets, voices) is one deep slate
                ai: '#6366F1', // AI-generated content: badges, the summary card, V.Ai
                ink: isDark ? '#e2e8f0' : '#1e293b',
                grid: isDark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.08)', surface: isDark ? '#0f172a' : '#ffffff',
            };
            const quietGrid = { borderColor: PAL.grid, strokeDashArray: 3, xaxis: { lines: { show: false } }, yaxis: { lines: { show: true } }, padding: { left: 4, right: 8, top: 0, bottom: 0 } };
            const quietAxis = { axisBorder: { show: false }, axisTicks: { show: false } };
            const baseChart = { toolbar: { show: false }, fontFamily: 'inherit', animations: { enabled: true, speed: 350, animateGradually: { enabled: false } }, zoom: { enabled: false } };

            // Trend: volume columns + net sentiment line, over exactly the last `trendDays` calendar days, so the axis always
            // matches the "last 7 days" label even on days with no coverage (those show as a zero bar and a gap in the line).
            const trendDays = d.trendDays || 7;
            const byDay = new Map<string, any>((d.trend || []).map((r: any) => [r.day, r]));
            const ymdUTC = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
            const label = (ymd: string) => { const dt = new Date(ymd + 'T00:00:00Z'); return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }); };
            const todayTs = Math.floor(Date.now() / 1000);
            const axisDays: string[] = [];
            for (let i = trendDays - 1; i >= 0; i--) axisDays.push(ymdUTC(todayTs - i * 86400));
            const gutter = { minWidth: 34, maxWidth: 34 };
            // One chart answers "is the tone shifting?": a column per day, as tall as the day's tagged articles, split into how they lean.
            // The old pair (volume bars over a net-sentiment line) needed two reads to answer that; here the shift shows in the colours.
            const toneByDay = axisDays.map((day) => { const r = byDay.get(day) || { n: 0, pos: 0, neg: 0 }; return { pos: r.pos || 0, neg: r.neg || 0, neu: Math.max(0, (r.n || 0) - (r.pos || 0) - (r.neg || 0)) }; });
            if (appState.charts.dashNet) { appState.charts.dashNet.destroy(); delete appState.charts.dashNet; } // the net-sentiment line was folded into the columns
            if (toneByDay.some((t) => t.pos + t.neu + t.neg > 0)) {
                make('dashTrend', '#dash-trend-chart', {
                    series: [{ name: 'Positive', data: toneByDay.map((t) => t.pos) }, { name: 'Neutral', data: toneByDay.map((t) => t.neu) }, { name: 'Negative', data: toneByDay.map((t) => t.neg) }],
                    chart: { ...baseChart, id: 'dashVolume', type: 'area', height: 280, stacked: true },
                    // a day with at least twice the usual articles is flagged on the chart, as in the card's header
                    ...(spikeIdx >= 0 ? { annotations: { xaxis: [{ x: label(axisDays[spikeIdx]), borderColor: '#d97706', strokeDashArray: 3, label: { text: 'Spike', orientation: 'horizontal', borderWidth: 0, style: { background: '#d97706', color: '#ffffff', fontSize: '10px', fontWeight: 600 } } }] } } : {}),
                    // smooth stacked areas with a soft gradient: the tone mix and the day's total rise and fall together
                    stroke: { curve: 'smooth', width: 3 }, dataLabels: { enabled: false },
                    markers: { size: 4, strokeWidth: 2, strokeColors: PAL.surface, hover: { size: 6 } },
                    colors: [PAL.pos, PAL.neu, PAL.neg], fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: 0.75, opacityTo: 0.15, stops: [0, 95, 100] } }, grid: quietGrid,
                    legend: { position: 'top', horizontalAlign: 'left', fontSize: '12px', labels: { colors: axisColor }, markers: { size: 5, shape: 'circle' }, itemMargin: { horizontal: 8 } },
                    xaxis: { categories: axisDays.map(label), ...quietAxis, ...axisStyle },
                    yaxis: { min: 0, forceNiceScale: true, tickAmount: 4, labels: { ...axisStyle.labels, ...gutter, formatter: wholeNumber } },
                    tooltip: { shared: true, intersect: false, y: { formatter: (v: number) => `${v} article${v === 1 ? '' : 's'}` } },
                });
            } else emptyNote('#dash-trend-chart', 'No tagged coverage in the last 7 days yet.');

            // RAG query
            document.getElementById('rag-ask')?.addEventListener('click', async () => {
                const q = (document.getElementById('rag-query') as HTMLInputElement)?.value?.trim();
                const out = document.getElementById('rag-answer');
                if (!q || !out) return;
                out.innerHTML = '<div class="spinner"></div> Searching…';
                try {
                    const res = await apiFetch('/api/rag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }) });
                    const d = await res.json();
                    if (d.error) throw new Error(d.error);
                    out.innerHTML = `<p>${escapeHtml(d.answer || 'No answer.')}</p>${d.sources?.length ? `<p class="text-secondary" style="font-size:0.8rem;margin-top:0.5rem;">Sources: ${d.sources.map((s: string) => escapeHtml(s)).join(', ')}</p>` : ''}`;
                } catch (e: any) { out.innerHTML = `<p class="error-message">${escapeHtml(e.message)}</p>`; }
            });

            // AI summary
            const summaryEl = document.getElementById('dash-ai-summary');
            if (summaryEl) {
                apiFetch('/api/ai-summary' + (appState.currentClientId ? '?clientId=' + encodeURIComponent(appState.currentClientId) : '')).then(r => r.json()).then((s: any) => {
                    summaryEl.innerHTML = s.summary
                        ? `<p>${escapeHtml(s.summary)}</p>${s.action ? `<p style="margin-top:0.5rem;"><strong>Suggested next step:</strong> ${escapeHtml(s.action)}</p>` : ''}<p class="text-secondary" style="margin-top:0.5rem;font-size:0.8rem;">Based on ${s.grounded || 0} headlines. AI estimate and suggestion; check before acting.</p>`
                        : `<p class="text-secondary">${escapeHtml(s.error || 'No summary available.')}</p>`;
                }).catch(() => { summaryEl.innerHTML = '<p class="text-secondary">Summary unavailable. Reload the page to try again.</p>'; });
            }

            // Top voices by sector
            const voicesEl = document.getElementById('dash-voices-body');
            // Hide "Other" is one filter for the page: it narrows the headlines and the top voices together (the sector chart never counts "Other").
            const paintVoices = (hide: boolean) => {
            if (!voicesEl) return;
            const topVoices = (d.topVoices || []).filter((v: any) => !hide || v.sector !== 'Other');
            if (topVoices.length) {
              const bySector: { [k: string]: { source: string; n: number }[] } = {};
              topVoices.forEach((v: any) => {
                (bySector[v.sector] = bySector[v.sector] || []).push({ source: v.source, n: v.n });
              });
              const sectors = Object.keys(bySector).slice(0, 4);
              voicesEl.innerHTML = sectors.map(s => `
                <div style="margin-bottom:0.75rem;">
                  <div style="font-size:0.8rem;font-weight:600;color:var(--text-secondary);margin-bottom:0.25rem;">${escapeHtml(s)}</div>
                  <ul style="margin:0;padding:0;list-style:none;font-size:0.85rem;">
                    ${bySector[s].slice(0, 3).map(v => `<li data-evidence-source="${escapeHtml(v.source)}" data-evidence-sector="${escapeHtml(s)}" tabindex="0" role="button" style="cursor:pointer;display:flex;justify-content:space-between;padding:0.2rem 0;border-bottom:1px solid #f1f5f9;"><span>${outletMark(v.source)}</span><span class="text-secondary">${v.n}</span></li>`).join('')}
                  </ul>
                </div>`).join('') || '<p class="text-secondary">No outlet data yet.</p>';
            } else {
              voicesEl.innerHTML = '<p class="text-secondary">' + (hide && (d.topVoices || []).length ? 'Every voice here is in Other. Turn the filter off to see them.' : 'Pull coverage to see top outlets by sector.') + '</p>';
            }
            };
            paintVoices(hideOther);
            (container as any).__paintVoices = paintVoices;

            // Where the coverage is, in 3D (city-map.ts): two tilted panes, a circle on every region, and a flight into the region's main city
            // when one is chosen. The library loads only now, when the dashboard is open. If the regions cannot be fetched the map is still drawn,
            // just without circles.
            if (document.getElementById('dash-region-map')) {
                apiFetch('/api/regions?days=7').then((r) => r.json())
                    .then((reg: any) => (reg && !reg.error && reg.regions ? reg.regions : []))
                    .catch(() => [])
                    .then((regions: any[]) => mountCityMaps({ rows: regions.filter((r: any) => r.total && r.lat && r.lng), spotHtml: regionSpotHtml, colorFor: sentimentColor }))
                    .catch((e) => console.error('city map', e));
            }

            if (appState.charts.dashMix) { appState.charts.dashMix.destroy(); delete appState.charts.dashMix; } // the donut was replaced by the bar in the lead figure

            // "Where is it worst?": one bar per sector, net sentiment from -100 to +100, vermilion to the left of zero and teal to the right.
            // A sector's tone only means something with enough articles behind it, so those under MIN_SECTOR_SAMPLE are left out, and the count
            // is in each label so a bar of +100 on five articles is never mistaken for one on five hundred.
            const sectorNet = namedSectors.filter((r) => r.total >= MIN_SECTOR_SAMPLE)
                .map((r) => ({ name: r.name, total: r.total, net: DASH_NS(r.pos, r.neg, r.total) as number }))
                .sort((a, b) => a.net - b.net);
            if (sectorNet.length) {
                make('dashSector', '#dash-sector-chart', {
                    series: [{ name: 'Net sentiment', data: sectorNet.map((r) => r.net) }],
                    chart: { ...baseChart, type: 'bar', height: Math.max(220, sectorNet.length * 38 + 60), events: { dataPointSelection: (_e: any, _c: any, cfg: any) => { const r = sectorNet[cfg.dataPointIndex]; if (r) void openEvidenceDrawer({ title: r.name + ' coverage', sector: r.name, onMonitor: () => goFeedEvidence({ sector: r.name }) }); } } },
                    plotOptions: { bar: { horizontal: true, barHeight: '58%', borderRadius: 4, colors: { ranges: [{ from: -100, to: -1, color: PAL.neg }, { from: 0, to: 0, color: PAL.neu }, { from: 1, to: 100, color: PAL.pos }] } } },
                    dataLabels: { enabled: true, formatter: (v: number) => (v > 0 ? '+' : '') + v, style: { fontSize: '11px', colors: [PAL.ink] }, offsetX: 18 },
                    stroke: { width: 0 }, fill: { opacity: 1 }, grid: { ...quietGrid, xaxis: { lines: { show: true } }, yaxis: { lines: { show: false } } },
                    annotations: { xaxis: [{ x: 0, borderColor: PAL.neu, strokeDashArray: 0 }] },
                    xaxis: { categories: sectorNet.map((r) => `${r.name} (${r.total})`), min: -100, max: 100, tickAmount: 4, ...quietAxis, labels: { ...axisStyle.labels, formatter: (v: any) => { const n = Math.round(Number(v)); return (n > 0 ? '+' : '') + n; } } },
                    yaxis: { labels: { style: { colors: axisColor, fontSize: '12px' }, maxWidth: 150 } },
                    legend: { show: false },
                    tooltip: { y: { formatter: (v: number) => `net ${v > 0 ? '+' : ''}${v}` } },
                });
            } else emptyNote('#dash-sector-chart', namedSectors.length ? `No sector has ${MIN_SECTOR_SAMPLE} tagged articles yet.` : (otherCount ? 'Only general news (“Other”) so far this week.' : 'No sector data yet.'));

            // "Who is writing": articles by outlet, one hue, longest bar first. Counts every stored article, tagged or not.
            const outlets = (d.sources || []).slice(0, 8);
            const phone = window.matchMedia('(max-width: 767px)').matches;
            if (outlets.length && phone) {
                const top = Math.max(...outlets.map((x: any) => x.n)) || 1;
                const box = document.getElementById('dash-outlet-chart');
                if (box) box.innerHTML = `<ul class="m-0 flex list-none flex-col gap-3 p-0">${outlets.map((x: any) => `<li data-evidence-source="${escapeHtml(x.source)}" tabindex="0" role="button" class="cursor-pointer"><div class="flex items-baseline justify-between gap-3 text-sm"><span class="truncate text-slate-700 app-dark:text-slate-200">${escapeHtml(x.source)}</span><span class="tabular-nums font-semibold text-slate-900 app-dark:text-slate-50">${x.n}</span></div><div class="mt-1 h-2.5 rounded-full bg-slate-100 app-dark:bg-slate-800"><div class="h-2.5 rounded-full" style="width:${Math.max(3, Math.round((x.n / top) * 100))}%;background:${PAL.volume}"></div></div></li>`).join('')}</ul>`;
            } else if (outlets.length) {
                // Share of the week's stored articles by outlet, as a donut with the total in the middle; a slice opens that outlet's headlines.
                const ramp = ['#6366F1', '#0EA5E9', '#14B8A6', '#8B5CF6', '#F59E0B', '#EC4899', '#06B6D4', '#3B82F6'];
                const outletTotal = outlets.reduce((t: number, o: any) => t + o.n, 0);
                make('dashOutlets', '#dash-outlet-chart', {
                    series: outlets.map((o: any) => o.n), labels: outlets.map((o: any) => o.source),
                    chart: { ...baseChart, type: 'donut', height: 300, events: { dataPointSelection: (_e: any, _c: any, cfg: any) => { const r = outlets[cfg.dataPointIndex]; if (r) void openEvidenceDrawer({ title: r.source + ': recent headlines', source: String(r.source) }); } } },
                    colors: ramp, stroke: { width: 3, colors: [PAL.surface] }, dataLabels: { enabled: false },
                    plotOptions: { pie: { expandOnClick: true, donut: { size: '66%', labels: { show: true, name: { show: true, fontSize: '13px', color: axisColor }, value: { show: true, fontSize: '24px', fontWeight: 700, color: PAL.ink, formatter: (v: any) => String(Math.round(Number(v))) }, total: { show: true, showAlways: true, label: 'Articles', color: axisColor, formatter: () => String(outletTotal) } } } } },
                    legend: { position: 'right', fontSize: '12px', labels: { colors: axisColor }, markers: { size: 5 }, itemMargin: { vertical: 3 }, formatter: (name: string, o: any) => name + '  ' + outlets[o.seriesIndex].n },
                    responsive: [{ breakpoint: 1100, options: { legend: { position: 'bottom' } } }],
                    tooltip: { y: { formatter: (v: number) => `${v} article${v === 1 ? '' : 's'} (${Math.round((v / (outletTotal || 1)) * 100)}%)` } },
                });
            } else emptyNote('#dash-outlet-chart', 'No outlet data yet.');

        }

        // --- LIVE-DATA MODULES: regional map, sector insights, entity search, reputation monitor ---
        // Everything here is computed from real stored coverage. Nothing is invented.
        const netOf = (pos: number, neg: number, n: number) => (n ? Math.round(((pos - neg) / n) * 100) : null);
        const netBadge = (net: number | null) => net === null
            ? '<span class="badge badge-ghost">no tags</span>'
            : `<span class="badge ${net > 5 ? 'badge-success' : net < -5 ? 'badge-error' : 'badge-ghost'}">Net ${net > 0 ? '+' : ''}${net}</span>`;
        const themeColor = (v: string, fallback: string) => getComputedStyle(document.body).getPropertyValue(v).trim() || fallback;
        // Net sentiment as a colour: the validated diverging palette (teal positive, grey neutral, vermilion negative), with dark-mode steps.
        // Green against red failed the colour-blind check, and amber for "neutral" read as a warning.
        const sentimentColor = (net: number | null) => {
            const dark = document.documentElement.getAttribute('data-theme') === 'dark';
            if (net === null) return dark ? '#7c8ba1' : '#94a3b8'; // no tagged articles yet: a mid grey that still shows on the map
            return net > 5 ? '#10B981' : net < -5 ? '#EF4444' : '#94A3B8';
        };
        const loadingHtml = (msg: string) => stateLoading(msg);
        const errorHtml = (msg: string) => `<div class="state-box state-box--error" role="alert"><p class="error-message">${escapeHtml(msg)}</p><p class="text-secondary">Your work is still here. Check your connection, then reload this screen.</p></div>`;
        const headlineLi = (h: any) => `<li class="dash-headline"><a href="${escapeHtml(h.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.title)}</a><div class="text-secondary">${escapeHtml(h.source)} · ${timeAgo(h.publishedAt)}</div></li>`;

        /** Insights: Regional Map, from headlines that name a Malaysian state or federal territory. */
        async function renderRegionalMapView() {
            const container = document.getElementById('nusapulse-map-view');
            if (!container) return;
            container.innerHTML = loadingHtml('Mapping coverage by state…');
            let d: any;
            try {
                d = await (await apiFetch('/api/regions?days=7')).json();
                if (d.error) throw new Error(d.error);
            } catch (e: any) { container.innerHTML = errorHtml('Could not load regional coverage: ' + e.message); return; }

            const home: string | null = appState.currentClient?.homeState || null;
            d.regions = Array.isArray(d.regions) ? d.regions : [];
            const rows = [...d.regions].sort((a: any, b: any) => b.total - a.total);
            const listHtml = rows.filter((r: any) => r.total).map((r: any) => `
                <li class="region-row" data-region="${escapeHtml(r.name)}" tabindex="0" role="button" aria-label="Show ${escapeHtml(r.name)} on the map"><div><strong>${escapeHtml(r.name)}</strong>${r.name === home ? ' <span class="badge badge-success">Home state</span>' : ''}<div class="text-secondary">${r.total} article${r.total === 1 ? '' : 's'}</div></div>${netBadge(netOf(r.pos, r.neg, r.tagged))}</li>`).join('')
                || '<li class="text-secondary">No headlines in the last 7 days name a state. News is collected automatically; this fills in shortly.</li>';

            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Regional Map</h2>
                    <p class="text-secondary">Coverage by state and federal territory over the last ${d.days} days. ${d.matched} of ${d.totalArticles} stored articles name a state.</p>
                </div></div>
                <div class="region-layout">
                    <div class="card"><div class="card-body"><div id="region-map" role="region" aria-label="Map of coverage by state" style="height:min(560px, 70vh); border-radius: 8px;"></div></div></div>
                    <div class="card"><div class="card-body pb-0"><h3>Most covered</h3></div><div class="card-body"><ul class="dash-list">${listHtml}</ul></div></div>
                </div>
                <p class="text-secondary" style="margin-top:1rem;">Counts come only from headlines that name the place, so national stories are not shown here. A story naming several states counts for each. Circle size is coverage volume; colour is net sentiment. Marker positions are approximate state centres.</p>`;

            if (appState.mapInstance) { try { appState.mapInstance.remove(); } catch { /* already gone */ } appState.mapInstance = null; }
            if (typeof L === 'undefined') return;
            const homeRegion = home ? d.regions.find((r: any) => r.name === home) : null;
            const map = L.map('region-map', { minZoom: 5, maxZoom: 12, zoomSnap: 0.5, maxBounds: [[-2, 93], [10, 123]], maxBoundsViscosity: 0.8 }).setView([4.2, 108], 5.5);
            // Streets by default; "Clean" hides the street map so the shading reads on a plain background.
            const streets = streetTiles().addTo(map);
            L.control.layers({ Streets: streets, Clean: L.layerGroup() }, undefined, { collapsed: true, position: 'topright' }).addTo(map);
            map.attributionControl.addAttribution('State outlines: geoBoundaries, OpenStreetMap contributors');
            appState.mapInstance = map;

            const byName = new Map<string, any>(d.regions.map((r: any) => [r.name, r]));
            const maxTotal = Math.max(1, ...d.regions.map((r: any) => r.total));
            const popupFor = (r: any) => `<strong>${escapeHtml(r.name)}</strong><br>${r.total} article${r.total === 1 ? '' : 's'}, ${r.tagged ? 'net sentiment ' + netOf(r.pos, r.neg, r.tagged) : 'not yet tagged'}<ul style="padding-left:1rem;margin:0.4rem 0 0;">${r.latest.map((h: any) => `<li><a href="${escapeHtml(httpUrl(h.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.title)}</a></li>`).join('')}</ul>`;
            const layers = new Map<string, any>();
            const border = themeColor('--border-color', '#9aa0a6');

            // The states and territories as outlines, shaded by net sentiment (colour) and coverage volume (depth). If the outlines cannot be
            // loaded the map falls back to a circle at the centre of each state, as before.
            const addCircles = () => d.regions.filter((r: any) => r.total).forEach((r: any) => {
                const col = sentimentColor(netOf(r.pos, r.neg, r.tagged));
                const m = L.circleMarker([r.lat, r.lng], { radius: 8 + Math.sqrt(r.total) * 3, color: col, fillColor: col, fillOpacity: 0.55, weight: 2 }).addTo(map).bindPopup(popupFor(r), { maxWidth: 320 });
                layers.set(r.name, m);
            });
            try {
                const res = await fetch('/data/malaysia-states.geojson');
                if (!res.ok) throw new Error('outlines unavailable');
                const geo = await res.json();
                const styleFor = (name: string) => {
                    const r = byName.get(name);
                    const isHome = name === home;
                    const base = r && r.total
                        ? { fillColor: sentimentColor(netOf(r.pos, r.neg, r.tagged)), fillOpacity: 0.22 + 0.5 * Math.sqrt(r.total / maxTotal) }
                        : { fillColor: themeColor('--text-secondary', '#888888'), fillOpacity: 0.07 };
                    return { ...base, color: isHome ? themeColor('--primary', '#2563eb') : border, weight: isHome ? 3 : 1, dashArray: isHome ? '5 4' : null };
                };
                const outline = L.geoJSON(geo, {
                    style: (f: any) => styleFor(f.properties.name),
                    onEachFeature: (f: any, layer: any) => {
                        const name = f.properties.name, r = byName.get(name);
                        layers.set(name, layer);
                        layer.bindTooltip(`${escapeHtml(name)}: ${r && r.total ? r.total + ' article' + (r.total === 1 ? '' : 's') : 'no coverage'}${name === home ? ' (home state)' : ''}`, { sticky: true });
                        if (r && r.total) layer.bindPopup(popupFor(r), { maxWidth: 320 });
                        layer.on({
                            mouseover: () => layer.setStyle({ weight: 3, fillOpacity: Math.min(0.85, (styleFor(name).fillOpacity as number) + 0.15) }),
                            mouseout: () => outline.resetStyle(layer),
                        });
                    },
                }).addTo(map);
                map.fitBounds(outline.getBounds(), { padding: [8, 8] });
                // Federal territories are too small to see at this zoom, so they also get a marker.
                d.regions.filter((r: any) => r.total && ['Kuala Lumpur', 'Putrajaya', 'Labuan'].includes(r.name)).forEach((r: any) => {
                    const col = sentimentColor(netOf(r.pos, r.neg, r.tagged));
                    L.circleMarker([r.lat, r.lng], { radius: 6 + Math.sqrt(r.total) * 2, color: col, fillColor: col, fillOpacity: 0.7, weight: 2 }).addTo(map).bindPopup(popupFor(r), { maxWidth: 320 });
                });
            } catch (e) {
                console.warn('state outlines not available, showing circles', e);
                addCircles();
                if (homeRegion) map.setView([homeRegion.lat, homeRegion.lng], 7);
            }

            // Legend: what the colours and the depth of shading mean.
            const legend = L.control({ position: 'bottomleft' });
            legend.onAdd = () => {
                const div = L.DomUtil.create('div', 'map-legend');
                div.innerHTML = `<div class="map-legend__title">Net sentiment</div>
                    <div><span class="map-legend__swatch" style="background:${sentimentColor(50)}"></span>Positive</div>
                    <div><span class="map-legend__swatch" style="background:${sentimentColor(0)}"></span>Mixed</div>
                    <div><span class="map-legend__swatch" style="background:${sentimentColor(-50)}"></span>Negative</div>
                    <div><span class="map-legend__swatch" style="background:${sentimentColor(null)}"></span>Not yet tagged</div>
                    <div class="map-legend__note">Deeper shade means more articles.</div>`;
                return div;
            };
            legend.addTo(map);

            // Choosing a state in the list zooms to it and opens its details.
            container.querySelectorAll<HTMLElement>('[data-region]').forEach((row) => {
                const go = () => {
                    const layer = layers.get(row.dataset.region || '');
                    if (!layer) return;
                    if (layer.getBounds) map.fitBounds(layer.getBounds(), { padding: [30, 30], maxZoom: 9 }); else map.setView(layer.getLatLng(), 9);
                    if (layer.getPopup && layer.getPopup()) layer.openPopup(layer.getBounds ? layer.getBounds().getCenter() : undefined);
                    document.getElementById('region-map')?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
                };
                row.addEventListener('click', go);
                row.addEventListener('keydown', (e) => { const k = (e as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { e.preventDefault(); go(); } });
            });
            setTimeout(() => map.invalidateSize(), 50);
        }

        /** Insights: Sector Analysis, from stored sector statistics. */
        async function renderSectorInsightsView() {
            const container = document.getElementById('nusapulse-insights-view');
            if (!container) return;
            container.innerHTML = loadingHtml('Loading sector statistics…');
            let d: any;
            try {
                d = await (await apiFetch('/api/sectors')).json();
                if (d.error) throw new Error(d.error);
            } catch (e: any) { container.innerHTML = errorHtml('Could not load sector statistics: ' + e.message); return; }

            let sort: SectorSort = { key: 'n', dir: 'desc' };
            const cols: { key: SectorSort['key']; label: string }[] = [{ key: 'sector', label: 'Sector' }, { key: 'n', label: 'Articles' }, { key: 'net', label: 'Net sentiment' }, { key: 'change', label: 'Change vs previous week' }];
            const changeCell = (c: number | null) => (c === null ? '<span class="text-secondary">after 2 weeks of data</span>' : (c >= 0 ? '▲ ' : '▼ ') + Math.abs(c) + '%');
            const paint = () => {
                const list: SectorRow[] = (d.sectors || []).map((r: any) => ({ sector: r.sector, n: r.n, pos: r.pos, neu: r.neu, neg: r.neg, prevN: d.hasPrior ? r.prevN : null }));
                const sorted = sortSectors(list, sort), tot = sectorTotal(list);
                const th = (c: { key: SectorSort['key']; label: string }) => {
                    const on = sort.key === c.key;
                    return `<th aria-sort="${on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort" data-sort="${c.key}">${c.label}${on ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button></th>`;
                };
                const body = sorted.map((r) => `<tr>
                    <td><strong>${escapeHtml(r.sector)}</strong></td><td>${r.n}</td>
                    <td>${r.pos} / ${r.neu} / ${r.neg}</td><td>${netBadge(netOf(r.pos, r.neg, r.n))}</td>
                    <td>${changeCell(changePct(r.n, r.prevN))}</td>
                    <td><button class="btn btn-outline" data-sector="${escapeHtml(r.sector)}">Headlines</button></td></tr>
                    <tr class="sector-detail hidden" data-detail="${escapeHtml(r.sector)}"><td colspan="6"></td></tr>`).join('') || '<tr><td colspan="6" class="text-secondary">No tagged coverage yet. News is collected automatically every 5 minutes.</td></tr>';
                const foot = sorted.length ? `<tfoot><tr class="table-total"><th scope="row">All sectors</th><td>${tot.n}</td><td>${tot.pos} / ${tot.neu} / ${tot.neg}</td><td>${netBadge(tot.n ? tot.net : null)}</td><td>${tot.change === null ? '<span class="text-secondary">n/a</span>' : changeCell(tot.change)}</td><td></td></tr></tfoot>` : '';
                container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Insights: Sector Analysis</h2>
                    <p class="text-secondary">Coverage and sentiment by sector over the last 7 days, from real stored articles tagged by AI.</p>
                    <p><span class="badge badge-outline" title="These figures count all stored Malaysian news. They are not filtered to one client.">Scope: all Malaysian news, every client</span></p>
                </div></div>
                <div class="card"><div class="card-body" style="overflow-x:auto;">
                    <table class="table table-sm"><thead><tr>${th(cols[0])}${th(cols[1])}<th>Pos / Neu / Neg</th>${th(cols[2])}${th(cols[3])}<th></th></tr></thead><tbody>${body}</tbody>${foot}</table>
                </div></div>
                <p class="text-secondary" style="margin-top:1rem;">The week-on-week change appears once the platform has collected at least two weeks of data. Net sentiment is positive minus negative as a share of articles, an AI estimate.</p>`;
                container.querySelectorAll<HTMLElement>('[data-sort]').forEach((b) => b.addEventListener('click', () => {
                    const key = b.dataset.sort as SectorSort['key'];
                    sort = sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'sector' ? 'asc' : 'desc' };
                    paint();
                    container.querySelector<HTMLElement>(`[data-sort="${key}"]`)?.focus();
                }));
                container.querySelectorAll('[data-sector]').forEach(btn => btn.addEventListener('click', async () => {
                    const sector = (btn as HTMLElement).dataset.sector || '';
                    const row = Array.from(container.querySelectorAll('.sector-detail')).find(r => (r as HTMLElement).dataset.detail === sector) as HTMLElement | undefined;
                    if (!row) return;
                    const cell = row.firstElementChild as HTMLElement;
                    if (!row.classList.contains('hidden')) { row.classList.add('hidden'); return; }
                    row.classList.remove('hidden');
                    cell.innerHTML = '<span class="text-secondary">Loading…</span>';
                    try {
                        const f = await (await apiFetch(`/api/feed?sector=${encodeURIComponent(sector)}&limit=6`)).json();
                        cell.innerHTML = `<ul class="dash-list">${(f.items || []).map(headlineLi).join('') || '<li class="text-secondary">No headlines.</li>'}</ul>`;
                    } catch { cell.innerHTML = '<span class="error-message">Could not load headlines.</span>'; }
                }));
            };
            paint();
        }

        /** Verify: Claim Check. Grounded in stored coverage only; the verdict cites headlines and spread is counted, not guessed. */
        // Cross-module quick actions: a headline in one module (Monitor feed, dashboard) can be sent to another, prefilled.
        // The target view reads and clears the prefill on render, so a plain switchView carries the context across.
        let claimCheckPrefill: string | null = null;
        let entitySearchPrefill: string | null = null;
        let pitchSubjectPrefill: string | null = null;
        let scenarioPrefill: string | null = null;
        /** A small row of actions for a headline, jumping to the module that acts on it, prefilled. */
        function headlineActions(title: string, url = ''): string {
            const t = escapeHtml(String(title || '').slice(0, 500));
            const sourceUrl = /^https?:\/\//i.test(String(url || '')) ? escapeHtml(String(url)) : '';
            // One quiet "Actions" control per headline, so the feed reads as headlines first.
            return `<details class="headline-menu"><summary>Actions</summary><span class="headline-actions">`
                + `<button type="button" class="link-button" data-action-claim="${t}">Check as claim</button>`
                + `<button type="button" class="link-button" data-action-search="${t}">Find coverage</button>`
                + `<button type="button" class="link-button" data-action-pitch="${t}">Draft a pitch</button>`
                + `<button type="button" class="link-button" data-action-risk="${t}">Plan a response</button>`
                + (/[一-鿿஀-௿]/.test(String(title || '')) || (String(title || '').toLowerCase().match(/(yang|dan|untuk|dengan|akan|dalam|kerajaan|negeri|projek|syarikat|bagi|pada|oleh|telah|kata|tidak|ini|itu|rakyat|menteri)/g) || []).length >= 2 ? `<button type="button" class="link-button" data-action-translate="${t}">Translate to English</button>` : '')
                + (sourceUrl ? `<button type="button" class="link-button" data-action-task-title="${t}" data-action-task-url="${sourceUrl}" aria-label="Create follow-up task: ${t}">Create follow-up task</button>` : '')
                + `</span></details>`;
        }
        /** Wires the headline action buttons inside a container so they jump to the right module, prefilled. */
        function wireHeadlineActions(container: HTMLElement) {
            container.querySelectorAll<HTMLElement>('[data-action-translate]').forEach(b => b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                const menu = b.closest('details') as HTMLElement | null;
                if (menu) void translateHeadline(b, menu, b.dataset.actionTranslate || '');
            }));
            container.querySelectorAll<HTMLElement>('[data-action-claim]').forEach(b => b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                claimCheckPrefill = b.dataset.actionClaim || '';
                switchView('veritas-claim-view');
            }));
            container.querySelectorAll<HTMLElement>('[data-action-search]').forEach(b => b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                entitySearchPrefill = b.dataset.actionSearch || '';
                switchView('duediligence-vetting-view');
            }));
            container.querySelectorAll<HTMLElement>('[data-action-pitch]').forEach(b => b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                pitchSubjectPrefill = b.dataset.actionPitch || '';
                switchView('outreach-pitches-view');
            }));
            container.querySelectorAll<HTMLElement>('[data-action-risk]').forEach(b => b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                scenarioPrefill = b.dataset.actionRisk || '';
                switchView('aegis-scenario-view');
            }));
            container.querySelectorAll<HTMLButtonElement>('[data-action-task-title][data-action-task-url]').forEach(b => b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                const title = b.dataset.actionTaskTitle || '';
                const url = b.dataset.actionTaskUrl || '';
                goToAndFill('workspace-workflow-view', () => {
                    const taskTitle = document.getElementById('wf-t-title') as HTMLInputElement | null;
                    const taskLink = document.getElementById('wf-t-link') as HTMLInputElement | null;
                    if (!taskTitle || !taskLink) return false;
                    taskTitle.value = `Review coverage: ${title}`.slice(0, 200);
                    taskLink.value = url;
                    taskTitle.focus();
                    return true;
                });
            }));
        }

        function renderClaimCheckView() {
            const container = document.getElementById('veritas-claim-view');
            if (!container) return;
            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Claim Check</h2>
                    <p class="text-secondary">Paste a claim or rumour, in English, Malay, Chinese or Tamil. It is checked against the Malaysian news the platform has stored, and every point links to its source.</p>
                </div><button id="claim-pdf-button" class="btn btn-outline" style="display: none;">Export as PDF</button></div>
                <div class="card" style="margin-bottom:1rem;"><div class="card-body">
                    <form class="claim-form" novalidate>
                        <textarea class="textarea textarea-bordered w-full claim-input" aria-label="Claim to check" maxlength="500" placeholder="e.g. Bank Negara has frozen all savings accounts"></textarea>${exampleChips('claim')}
                        <button class="btn btn-primary" type="submit">Check claim</button>
                    </form>
                </div></div>
                <div id="claim-results"></div>`;
            const form = container.querySelector('.claim-form') as HTMLFormElement;
            const input = container.querySelector('.claim-input') as HTMLTextAreaElement;
            const out = document.getElementById('claim-results') as HTMLElement;
            const pdfBtn = document.getElementById('claim-pdf-button') as HTMLElement;
            // Export PDF builds a written report from the last check (report-briefing.ts), not a picture of the screen.
            let lastClaimModel: ClaimModel | null = null;
            pdfBtn.addEventListener('click', (ev) => runDataReport(ev.currentTarget as HTMLButtonElement, () => {
                if (!lastClaimModel) throw new Error('Run a check first.');
                const now = new Date();
                buildClaimPdf(jspdf.jsPDF, { ...lastClaimModel, reference: reportReference(now) }).save(reportFileName('Claim Check', lastClaimModel.client, now));
            }));

            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const claim = input.value.trim();
                if (claim.length < 8) { out.innerHTML = errorHtml('Enter a claim of at least 8 characters.'); return; }
                pdfBtn.style.display = 'none';
                out.innerHTML = loadingHtml('Checking against stored coverage…');
                let d: any;
                try {
                    const res = await apiFetch('/api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claim }) });
                    const text = await res.text();
                    try { d = JSON.parse(text); } catch { throw new Error(`The server returned an unexpected reply (HTTP ${res.status}). Try again in a moment.`); }
                    if (!res.ok || (d.error && !d.evidence)) throw new Error(d.error || `Claim check failed (HTTP ${res.status}).`);
                } catch (err: any) { out.innerHTML = errorHtml(err.message); return; }

                const day = (t: number | null) => t ? new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'n/a';
                const tone: Record<string, string> = { Supported: 'positive', Contradicted: 'negative', Mixed: 'neutral', Unverified: 'neutral' };
                const item = (i: number) => { const ev = d.evidence[i]; return `<li class="dash-headline"><a href="${escapeHtml(ev.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ev.title)}</a><div class="text-secondary">${escapeHtml(ev.source)} · ${timeAgo(ev.publishedAt)} · similarity ${Math.round(ev.score * 100)}%</div></li>`; };
                const group = (title: string, idx: number[]) => idx.length ? `<div class="vf-sub"><h5>${title}</h5><ul class="dash-list">${idx.map(item).join('')}</ul></div>` : '';
                const cited = new Set<number>([...(d.supporting || []), ...(d.contradicting || [])]);
                const related = d.evidence.map((_: any, i: number) => i).filter((i: number) => !cited.has(i));
                const maxDay = Math.max(1, ...d.spread.timeline.map((t: any) => t.n));

                const claimSha = await (async () => { try { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(d.claim)))).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { return ''; } })();
                const clientName = appState.currentClient?.name || '';
                const firstClaim = (() => { try { return localStorage.getItem('claimSeen') !== '1'; } catch { return true; } })();
                try { localStorage.setItem('claimSeen', '1'); } catch { /* ok */ }
                out.innerHTML = `
                    <div class="card vf-result" data-claim-id="${escapeHtml(String(d.id || ''))}">
                        <div class="card-body">
                            <div class="vf-meta">
                                ${clientName ? `<span class="client-chip" title="The client this check is filed under">Client: ${escapeHtml(clientName)}</span>` : ''}
                                <span class="vf-meta__item">${escapeHtml(formatStamp(new Date()))}</span>
                                ${claimSha ? `<span class="vf-meta__item" title="SHA-256 of the claim text exactly as checked: ${claimSha}">Claim SHA-256 <span class="ep-hash">${claimSha.slice(0, 12)}…${claimSha.slice(-6)}</span></span>` : ''}
                            </div>
                            <blockquote class="vf-claim">${escapeHtml(d.claim)}</blockquote>
                            <div class="vf-verdict compliance-card compliance-card--neutral">
                                <div class="compliance-card-body pb-0"><span class="compliance-card__title">${d.verdict ? `<span class="sentiment-tag sentiment-tag--${tone[d.verdict]}">${escapeHtml(d.verdict)}</span> Confidence: ${escapeHtml(d.confidence)}` : 'No verdict was produced'}</span></div>
                                ${d.reasoning ? `<p><strong>Assessment:</strong> ${escapeHtml(d.reasoning)} ${estimateBadge()}</p>` : ''}
                                ${d.error ? `<p class="error-message">${escapeHtml(d.error)}</p>` : ''}
                            </div>
                            <p class="vf-guard" role="note">${unverifiedBadge('Stored headlines only')} Based on ${d.corpus.articles} stored headlines, not the open web. “Unverified” means no evidence was found, not that the claim is false.</p>
                            <div class="vf-grid">
                                <section class="vf-col" aria-label="Evidence">
                                    <h4>Evidence ${verifiedBadge()}</h4>
                                    ${group('Supports the claim', d.supporting || [])}
                                    ${group('Contradicts the claim', d.contradicting || [])}
                                    ${group(cited.size ? 'Other related coverage' : 'Related coverage', related)}
                                    ${!d.evidence.length ? '<p class="text-secondary">No stored headline matches this claim.</p>' : ''}
                                </section>
                                <section class="vf-col" aria-label="Spread and harm">
                                    <h4>Spread and harm</h4>
                                    <div class="vf-facts">
                                        <div><span class="vf-facts__label">Harm if false and shared</span><strong>${escapeHtml(d.risk || '—')}</strong><span class="text-secondary">${escapeHtml(d.riskReason || '')}</span></div>
                                        <div><span class="vf-facts__label">Related coverage</span><strong class="num">${d.spread.matches}</strong><span class="text-secondary">${d.spread.sources.length} outlet${d.spread.sources.length === 1 ? '' : 's'} · first seen ${day(d.spread.firstSeen)}</span></div>
                                    </div>
                    ${d.spread.matches ? `<div class="vf-sub"><h5>Spread in stored coverage</h5><div>
                        <table class="table table-sm"><thead><tr><th>Date</th><th>Related articles</th><th></th></tr></thead><tbody>${d.spread.timeline.map((t: any) => `<tr><td>${escapeHtml(t.day)}</td><td>${t.n}</td><td><span style="display:inline-block;height:0.6rem;width:${Math.round((t.n / maxDay) * 100)}%;min-width:0.4rem;background:currentColor;opacity:0.5;border-radius:3px;" aria-hidden="true"></span></td></tr>`).join('')}</tbody></table>
                        <p class="text-secondary" style="margin-top:0.75rem;">Outlets: ${d.spread.sources.map((s: any) => `${escapeHtml(s.source)} (${s.n})`).join(', ')}</p>
                    </div></div>` : ''}
                                </section>
                            </div>
                            <div class="vf-actions" data-no-pdf>
                                <button type="button" class="btn btn-outline" id="claim-to-holding">Draft holding statement in Protect</button>
                            </div>
                            <details class="how-to-read text-secondary"${firstClaim ? ' open' : ''}><summary><strong>How to read this check</strong></summary><p class="text-secondary"><strong>Read this first:</strong> the verdict is based on headlines the platform has stored (${d.corpus.articles} articles, going back to ${day(d.corpus.oldest)}), not full articles and not the open web. “Unverified” means the platform has no evidence either way, not that the claim is true or false. Confirm with the original sources before publishing or responding.</p></details>
                        </div>
                    </div>`;
                document.getElementById('claim-to-holding')?.addEventListener('click', () => goToAndFill('aegis-scenario-view', () => {
                    const t = document.getElementById('scenario-title-input') as HTMLInputElement | null, dd = document.getElementById('scenario-details-input') as HTMLTextAreaElement | null; if (!t || !dd) return false;
                    t.value = 'A claim circulating about ' + (clientName || 'the organisation');
                    dd.value = `Claim: "${d.claim}". Claim Check result: ${d.verdict || 'no verdict'}${d.confidence ? ' (confidence ' + d.confidence + ')' : ''}. Based on stored headlines only. Prepare a holding statement and next steps.`; dd.focus(); return true;
                }));
                document.getElementById('claim-to-image')?.addEventListener('click', () => document.querySelector<HTMLElement>('.sub-nav-item[data-view="veritas-deepfake-view"]')?.click());
                const toItem = (i: number): any => { const ev = d.evidence[i]; return { title: ev.title, url: ev.url, source: ev.source, publishedAt: ev.publishedAt, extra: `similarity ${Math.round(ev.score * 100)}%` }; };
                lastClaimModel = {
                    org: authState.org?.name || '', client: clientName, reference: '', generated: formatStamp(new Date()), claim: d.claim, claimSha,
                    verdict: d.verdict || '', confidence: d.confidence || '', reasoning: d.reasoning || '', error: d.error || '',
                    corpusArticles: d.corpus.articles, corpusOldest: day(d.corpus.oldest),
                    supporting: (d.supporting || []).map(toItem), contradicting: (d.contradicting || []).map(toItem), related: related.slice(0, 10).map(toItem),
                    risk: d.risk || '', riskReason: d.riskReason || '',
                    spread: {
                        matches: d.spread.matches, outlets: d.spread.sources.length, firstSeen: day(d.spread.firstSeen),
                        days: d.spread.timeline.map((t: any) => ({ label: new Date(t.day + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), n: t.n, net: null })),
                        sources: d.spread.sources.map((x: any) => ({ name: x.source, n: x.n })),
                    },
                };
                if (d.verdict) pdfBtn.style.display = '';
            });

            // Arrived here from a headline's "Check as claim" action: fill it in and run straight away.
            if (claimCheckPrefill) {
                input.value = claimCheckPrefill.slice(0, 500);
                claimCheckPrefill = null;
                if (input.value.trim().length >= 8) form.requestSubmit();
            }
        }

        /** Searches the platform's stored coverage for a name. Shared by Entity Search and Reputation Monitor. */
        async function runCoverageSearch(q: string, out: HTMLElement) {
            out.innerHTML = loadingHtml('Searching stored coverage…');
            let d: any;
            try {
                d = await (await apiFetch(`/api/search?q=${encodeURIComponent(q)}`)).json();
                if (d.error) throw new Error(d.error);
            } catch (e: any) { out.innerHTML = errorHtml(e.message); return; }

            // Related by meaning: finds stories that do not contain the exact words, including in other languages.
            let semHtml = '';
            try {
                const s = await (await apiFetch('/api/semantic?q=' + encodeURIComponent(q))).json();
                const seen = new Set((d.news as any[]).map(n => n.url));
                const related = (s.items || []).filter((i: any) => !seen.has(i.url)).slice(0, 10);
                if (s.available && related.length) {
                    semHtml = `<div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Related by meaning</h3></div><div class="card-body"><p class="text-secondary" style="margin-bottom:0.75rem;">Stories about the same subject that may not contain the exact words, including in Malay, Chinese or Tamil.</p><ul class="dash-list">${related.map((i: any) => `<li class="dash-headline"><a href="${escapeHtml(i.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.title)}</a><div class="text-secondary">${escapeHtml(i.source)} · ${timeAgo(i.publishedAt)} · similarity ${Math.round(i.score * 100)}%</div></li>`).join('')}</ul></div></div>`;
                }
            } catch { /* semantic search is optional */ }
            const tagged = d.tally.Positive + d.tally.Neutral + d.tally.Negative;
            const oldest = d.corpus.oldest ? new Date(d.corpus.oldest * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'n/a';
            const newsHtml = d.news.map((n: any) => `<li class="dash-headline"><a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>
                <div class="text-secondary">${outletMark(n.source)} · ${timeAgo(n.publishedAt)}${n.sector ? ' · ' + escapeHtml(n.sector) : ''}${n.sentiment ? ` · <span class="sentiment-tag sentiment-tag--${escapeHtml(n.sentiment.toLowerCase())}">${escapeHtml(n.sentiment)}</span>` : ''}</div></li>`).join('');
            const socialHtml = d.social.map((s: any) => `<li class="dash-headline"><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.text)}</a>
                <div class="text-secondary">${escapeHtml(s.channel)} · ${escapeHtml(s.label || '')} · ${timeAgo(s.publishedAt)}</div></li>`).join('');

            out.innerHTML = `
                <div class="kpi-grid">
                    <div class="card kpi"><div class="kpi__label">Articles mentioning “${escapeHtml(d.q)}”</div><div class="kpi__value">${d.news.length}${d.news.length === 60 ? '+' : ''}</div><div class="kpi__sub">headline matches</div></div>
                    <div class="card kpi"><div class="kpi__label">Net sentiment</div><div class="kpi__value">${tagged ? (netOf(d.tally.Positive, d.tally.Negative, tagged)! > 0 ? '+' : '') + netOf(d.tally.Positive, d.tally.Negative, tagged) : '—'}</div><div class="kpi__sub">${d.tally.Positive} positive · ${d.tally.Neutral} neutral · ${d.tally.Negative} negative</div></div>
                    <div class="card kpi"><div class="kpi__label">Social mentions</div><div class="kpi__value">${d.social.length}</div><div class="kpi__sub">YouTube / Reddit, if connected</div></div>
                </div>
                <div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>News</h3></div><div class="card-body"><ul class="dash-list">${newsHtml || '<li class="text-secondary">No stored headlines mention this name.</li>'}</ul></div></div>
                ${d.social.length ? `<div class="card" style="margin-bottom:1rem;"><div class="card-body pb-0"><h3>Social</h3></div><div class="card-body"><ul class="dash-list">${socialHtml}</ul></div></div>` : ''}
                <p class="text-secondary">Searched ${d.corpus.articles} stored articles, going back to ${oldest}. <strong>No result here does not mean no risk</strong>: this covers only the news the platform collects, and it is not a background check.</p>`;
            insertSemanticCard(out, semHtml);
        }

        function insertSemanticCard(out: HTMLElement, html: string) {
            if (!html) return;
            const cards = out.querySelectorAll(':scope > .card:not(.kpi)');
            if (cards.length) (cards[0] as HTMLElement).insertAdjacentHTML('afterend', html);
        }

        /** The research agent card: runs /api/research, draws the report with clickable citations, and exports it as a PDF. */
        function wireResearchAgent(root: HTMLElement) {
            const form = root.querySelector('.research-form') as HTMLFormElement | null, out = root.querySelector('.research-out') as HTMLElement | null;
            if (!form || !out) return;
            const q = form.querySelector('.research-q') as HTMLTextAreaElement, days = form.querySelector('.research-days') as HTMLSelectElement, live = form.querySelector('.research-live') as HTMLInputElement, pdfBtn = form.querySelector('.research-pdf') as HTMLButtonElement;
            let last: ResearchModel | null = null;
            const cite = (text: string) => escapeHtml(text).replace(/\[(\d{1,3})\]/g, '<a class="cite" href="#rs-$1">[$1]</a>');
            const chip = (c: string) => `<span class="au-chip au-chip--${c === 'High' ? 'pos' : c === 'Medium' ? 'neu' : 'neg'}">${escapeHtml(c)}</span>`;
            const refs = (ns: number[]) => ns.map((n) => `<a class="cite" href="#rs-${n}">[${n}]</a>`).join('');
            pdfBtn.addEventListener('click', (ev) => runDataReport(ev.currentTarget as HTMLButtonElement, () => {
                if (!last) throw new Error('Run a research question first.');
                const now = new Date();
                buildResearchPdf(jspdf.jsPDF, { ...last, reference: reportReference(now) }).save(reportFileName('Research Report', last.client, now));
            }));
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const question = q.value.trim();
                if (question.length < 6) { out.innerHTML = errorHtml('Ask a full question of at least a few words.'); return; }
                pdfBtn.style.display = 'none'; last = null;
                out.innerHTML = loadingHtml('Planning searches, reading results and checking gaps. This can take up to a minute…');
                let d: any;
                try {
                    const res = await apiFetch('/api/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, days: Number(days.value), live: live.checked, clientId: appState.currentClientId || undefined }) });
                    d = await readApiJson(res);
                    if (d.error) throw new Error(d.error);
                } catch (err: any) { out.innerHTML = errorHtml(err.message || 'The research could not be completed.'); return; }
                const cov = d.coverage || {};
                const trail = (d.trail || []).map((t: any) => `<li><span class="text-secondary">Round ${t.round}</span> “${escapeHtml(t.query)}” found ${t.archive} stored${t.live ? ` and ${t.live} from open news` : ''}</li>`).join('');
                if (d.empty) { out.innerHTML = `<p><strong>Nothing found.</strong> ${cov.queries || 0} searches over ${cov.days} days found no matching coverage, so no report was written. Try a longer period, a broader question, or the name as it appears in headlines.</p>${trail ? `<details><summary>What was searched</summary><ul>${trail}</ul></details>` : ''}`; return; }
                const r = d.report;
                last = { org: String(authState.org?.name || ''), client: appState.currentClient?.name || '', reference: '', generated: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), question, report: r, sources: d.sources, considered: d.considered, trail: d.trail, coverage: cov } as ResearchModel;
                out.innerHTML = `
                    <div class="research-head"><h4 style="margin:0 0 .25rem;">${cite(r.headline)}</h4><p class="text-secondary" style="margin:0 0 .75rem;">Confidence ${chip(r.confidence)} ${estimateBadge()} · ${d.sources.length} of ${d.considered} sources cited · ${cov.queries} searches over ${cov.days} days</p></div>
                    <p>${cite(r.summary)}</p>
                    ${r.findings.length ? `<h4>Key findings</h4><ul class="research-findings">${r.findings.map((f: any) => `<li>${chip(f.confidence)} ${cite(f.point)} ${refs(f.evidence)} <span class="text-secondary">(${f.outlets} outlet${f.outlets === 1 ? '' : 's'})</span></li>`).join('')}</ul>` : ''}
                    ${r.timeline.length ? `<h4>Timeline</h4><ol class="research-timeline">${r.timeline.map((t: any) => `<li><strong>${escapeHtml(t.date)}</strong> ${cite(t.event)} ${refs(t.evidence)}</li>`).join('')}</ol>` : ''}
                    ${r.voices.length ? `<h4>Who is saying what</h4><ul>${r.voices.map((v: string) => `<li>${cite(v)}</li>`).join('')}</ul>` : ''}
                    ${r.gaps.length ? `<h4>What the sources do not tell us</h4><ul>${r.gaps.map((v: string) => `<li>${escapeHtml(v)}</li>`).join('')}</ul>` : ''}
                    ${r.nextSteps.length ? `<h4>Next steps</h4><ol>${r.nextSteps.map((v: string) => `<li>${escapeHtml(v)}</li>`).join('')}</ol>` : ''}
                    <h4>Sources</h4><ol class="research-sources" style="list-style:none;padding:0;">${d.sources.map((s: any) => `<li id="rs-${s.n}" class="dash-headline"><strong>[${s.n}]</strong> ${s.url ? `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.title)}</a>` : escapeHtml(s.title)}<div class="text-secondary">${escapeHtml(s.source || '')} · ${timeAgo(s.publishedAt)}${s.sentiment ? ' · ' + escapeHtml(s.sentiment) : ''}${s.via === 'live' ? ' · open news' : ''}</div></li>`).join('')}</ol>
                    <details><summary>How this was researched</summary><ul>${trail}</ul></details>
                    <p class="text-secondary" style="font-size:.85rem;">${escapeHtml(r.limitations || '')} Only headlines were read. Sentiment tags and confidence are AI estimates${r.unsupportedDropped ? `; ${r.unsupportedDropped} statement${r.unsupportedDropped === 1 ? '' : 's'} without a valid source ${r.unsupportedDropped === 1 ? 'was' : 'were'} removed` : ''}. Check the sources before you quote them.</p>`;
                pdfBtn.style.display = '';
            });
        }

        function renderCoverageSearch(container: HTMLElement, title: string, subtitle: string, preset: string, autoRun: boolean) {
            container.innerHTML = `
                <div class="view-header"><div><h2>${title}</h2><p class="text-secondary">${subtitle}</p></div></div>
                <div class="card" style="margin-bottom:1rem;"><div class="card-body">
                    <form class="coverage-form" novalidate>
                        <input class="input input-bordered w-full coverage-input" aria-label="Person, company or topic to search" maxlength="80" placeholder="Person, company or topic" value="${escapeHtml(preset)}">
                        <button class="btn btn-primary" type="submit">Search coverage</button>
                    </form>
                    ${exampleChips('entity')}
                </div></div>
                <div class="card" style="margin-bottom:1rem;"><div class="card-body">
                    <h3>Research agent</h3>
                    <p class="text-secondary">Ask a full question. It plans several searches, reads what comes back, looks for gaps, searches again and writes a report where every point cites its sources. It reads headlines, not full articles.</p>
                    <form class="research-form" novalidate>
                        <textarea class="textarea textarea-bordered w-full research-q" aria-label="Research question" maxlength="600" rows="2" placeholder="e.g. How has the press covered Maybank's app outages this year, and what are people asking for?"></textarea>
                        <div style="display:flex;gap:.6rem;flex-wrap:wrap;align-items:center;margin-top:.5rem;">
                            <label class="text-secondary" for="research-days">Look back</label>
                            <select id="research-days" class="select select-bordered research-days"><option value="30">30 days</option><option value="90" selected>90 days</option><option value="365">1 year</option><option value="1825">5 years</option></select>
                            <label class="text-secondary" style="display:flex;gap:.3rem;align-items:center;"><input type="checkbox" class="research-live" checked> Include open news (GDELT)</label>
                            <button class="btn btn-primary" type="submit">Run research</button>
                            <button class="btn btn-outline research-pdf" type="button" style="display:none;">Export as PDF</button>
                        </div>
                    </form>
                    <div class="research-out" aria-live="polite" style="margin-top:1rem;"></div>
                </div></div>
                <div class="coverage-results"></div>`;
            wireResearchAgent(container);
            const form = container.querySelector('.coverage-form') as HTMLFormElement;
            const input = container.querySelector('.coverage-input') as HTMLInputElement;
            const out = container.querySelector('.coverage-results') as HTMLElement;
            form.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim().length >= 2) runCoverageSearch(input.value.trim(), out); });
            if (autoRun && preset) runCoverageSearch(preset, out);
        }

        /** Due Diligence: Entity Search (real stored coverage only). */
        function renderEntitySearchView() {
            const container = document.getElementById('duediligence-vetting-view');
            // A headline's "Find coverage" action lands here with the topic prefilled and the search run.
            const preset = (entitySearchPrefill || '').slice(0, 80);
            entitySearchPrefill = null;
            if (container) renderCoverageSearch(container, 'Entity Search', 'Find what Malaysian news the platform has stored about a person, company or topic. Every result links to its source.', preset, !!preset);
        }

        /** Protect: Reputation Monitor. Every stored mention of the current client, all time, grouped. */
        let repGroupBy: 'month' | 'sentiment' | 'source' | 'sector' = 'month';
        let repBackfillRunning = false, repBackfillCancel = false;
        const REP_GROUPS: { [k: string]: string } = { month: 'Month', sentiment: 'Sentiment', source: 'Outlet', sector: 'Sector' };
        const fullDate = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

        /** Splits mentions into labelled groups, in a sensible order for each way of grouping. */
        function groupMentions(items: any[], by: string): { key: string; label: string; items: any[]; year?: string }[] {
            const map = new Map<string, any[]>();
            const keyOf = (i: any) => by === 'month' ? new Date(i.publishedAt * 1000).toISOString().slice(0, 7)
                : by === 'sentiment' ? (i.sentiment || 'Untagged') : by === 'source' ? (i.source || 'Unknown') : (i.sector || 'Untagged');
            for (const i of items) { const k = keyOf(i); (map.get(k) || map.set(k, []).get(k)!).push(i); }
            const groups = [...map.entries()].map(([key, list]) => ({
                key, items: list,
                label: by === 'month' ? new Date(key + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : key,
                year: by === 'month' ? key.slice(0, 4) : undefined,
            }));
            if (by === 'month') groups.sort((a, b) => b.key.localeCompare(a.key));
            else if (by === 'sentiment') { const o = ['Negative', 'Neutral', 'Positive', 'Untagged']; groups.sort((a, b) => o.indexOf(a.key) - o.indexOf(b.key)); }
            else groups.sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label));
            return groups;
        }

        function sentimentBar(list: any[]) {
            const c = { Positive: 0, Neutral: 0, Negative: 0, Untagged: 0 } as { [k: string]: number };
            list.forEach(i => { c[i.sentiment && c[i.sentiment] !== undefined ? i.sentiment : 'Untagged']++; });
            const n = list.length || 1;
            const seg = (k: string, cls: string) => c[k] ? `<span class="rep-seg rep-seg--${cls}" style="width:${(c[k] / n) * 100}%"></span>` : '';
            return `<span class="rep-bar" role="img" aria-label="${c.Positive} positive, ${c.Neutral} neutral, ${c.Negative} negative, ${c.Untagged} not yet tagged">${seg('Positive', 'pos')}${seg('Neutral', 'neu')}${seg('Negative', 'neg')}${seg('Untagged', 'unt')}</span>`;
        }

        function mentionLi(i: any) {
            return `<li class="dash-headline"><a href="${escapeHtml(i.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.title)}</a>
                <div class="text-secondary">${riskBadge(i)} ${outletMark(i.source)} · ${fullDate(i.publishedAt)}${i.sector ? ' · ' + escapeHtml(i.sector) : ''}${i.sentiment ? ` · <span class="sentiment-tag sentiment-tag--${escapeHtml(String(i.sentiment).toLowerCase())}">${escapeHtml(i.sentiment)}${i.reviewed ? ' (reviewed)' : ''}</span>` : ' · <span class="text-secondary">not yet tagged</span>'}</div></li>`;
        }

        function renderTimeline(out: HTMLElement, d: any) {
            const items: any[] = d.items;
            riskMinConf = d.minConf ?? riskMinConf;
            if (!items.length) { out.innerHTML = `<div class="empty-state"><p>No stored coverage mentions ${escapeHtml(d.client.name)} yet. Load the all-time history above. News is collected automatically every 5 minutes.</p></div>`; return; }
            const tagged = items.filter(i => i.sentiment).length;
            const pos = items.filter(i => i.sentiment === 'Positive').length, neg = items.filter(i => i.sentiment === 'Negative').length;
            const net = tagged ? Math.round(((pos - neg) / tagged) * 100) : null;
            const groups = groupMentions(items, repGroupBy);
            const PAGE = 25;
            let lastYear = '';
            const html = groups.map((g, gi) => {
                const yearHead = g.year && g.year !== lastYear ? `<h3 class="rep-year">${g.year}</h3>` : '';
                if (g.year) lastYear = g.year;
                return `${yearHead}<details class="rep-group" ${gi < 2 ? 'open' : ''} data-group="${escapeHtml(g.key)}">
                    <summary><span class="rep-group__label">${escapeHtml(g.label)}</span><span class="rep-group__count">${g.items.length} ${g.items.length === 1 ? 'article' : 'articles'}</span>${sentimentBar(g.items)}</summary>
                    <ul class="dash-list">${g.items.slice(0, PAGE).map(mentionLi).join('')}</ul>
                    ${g.items.length > PAGE ? `<button class="btn btn-outline" data-more="${escapeHtml(g.key)}">Show all ${g.items.length}</button>` : ''}
                </details>`;
            }).join('');
            out.innerHTML = `
                <div class="kpi-grid">
                    <div class="card kpi"><div class="kpi__label">${d.years >= 10 ? 'Articles, all time' : `Articles, last ${d.years} years`}</div><div class="kpi__value">${d.total}${d.truncated ? '+' : ''}</div><div class="kpi__sub">${d.truncated ? 'showing the newest ' + items.length : 'headlines naming ' + escapeHtml(d.client.name)}</div></div>
                    <div class="card kpi"><div class="kpi__label">Net sentiment</div><div class="kpi__value">${net === null ? '—' : (net > 0 ? '+' : '') + net}</div><div class="kpi__sub">${pos} positive · ${neg} negative · ${items.length - tagged} not yet tagged</div></div>
                    <div class="card kpi"><div class="kpi__label">Earliest article</div><div class="kpi__value" style="font-size:1.25rem;">${fullDate(d.oldest)}</div><div class="kpi__sub">latest ${fullDate(d.newest)}</div></div>
                </div>
                <div class="card" style="margin:1rem 0;"><div class="card-body" style="display:flex; gap:0.75rem; align-items:center; flex-wrap:wrap;">
                    <label for="rep-group-by"><strong>Group by</strong></label>
                    <select id="rep-group-by" class="select select-bordered w-full" style="width:auto;">${Object.entries(REP_GROUPS).map(([k, v]) => `<option value="${k}" ${k === repGroupBy ? 'selected' : ''}>${v}</option>`).join('')}</select>
                    <span class="text-secondary">${groups.length} ${groups.length === 1 ? 'group' : 'groups'}</span>
                </div></div>
                <div class="rep-groups">${html}</div>`;
            out.querySelector('#rep-group-by')?.addEventListener('change', (e) => { repGroupBy = (e.target as HTMLSelectElement).value as typeof repGroupBy; renderTimeline(out, d); });
            out.querySelectorAll<HTMLElement>('[data-more]').forEach(btn => btn.addEventListener('click', () => {
                const g = groups.find(x => x.key === btn.dataset.more);
                if (!g) return;
                (btn.previousElementSibling as HTMLElement).innerHTML = g.items.map(mentionLi).join('');
                btn.remove();
            }));
        }

        /** Loads the whole history for the client (back to 2015), one quarter at a time, then tags it with AI. */
        async function runHistoryBackfill(clientId: string, say: (msg: string, pct?: number) => void) {
            const res = await apiFetch(`/api/backfill?clientId=${encodeURIComponent(clientId)}`);
            const plan = await readApiJson(res);
            if (plan.error) throw new Error(plan.error);
            const todo = plan.windows.filter((w: any) => !w.done);
            let found = 0, capped = 0; const failed: string[] = [];
            for (let n = 0; n < todo.length; n++) {
                if (repBackfillCancel) return { stopped: true, found, capped, failed };
                const w = todo[n];
                say(`Searching ${w.label} (${n + 1} of ${todo.length})…`, (n / (todo.length + 1)) * 100);
                let done = false;
                for (let attempt = 0; attempt < 5 && !done; attempt++) {
                    const r = await readApiJson(await apiFetch('/api/backfill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId, action: 'fetch', window: w.index }) }));
                    if (r.ok) { found += r.added || 0; if (r.capped) capped++; done = true; }
                    else if (r.retry) await sleep(((r.retryAfter || 6) + 1) * 1000);
                    else { if (r.error && !failed.includes(w.label)) failed.push(w.label); break; }
                }
                if (!done && !failed.includes(w.label)) failed.push(w.label);
                await sleep(9000); // the history source allows one request every 5 seconds and is often slow
            }
            // Tag what was found, so sentiment is available for the old articles too.
            for (let i = 0; i < 60; i++) {
                if (repBackfillCancel) return { stopped: true, found, capped, failed };
                const r = await readApiJson(await apiFetch('/api/backfill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId, action: 'tag' }) }));
                if (r.error) { failed.push('tagging'); break; }
                say(r.untagged ? `Tagging sentiment… ${r.untagged} left` : 'Tagging done.', 85 + (i % 10));
                if (!r.untagged || (!r.tagged && r.failures)) break;
            }
            return { stopped: false, found, capped, failed };
        }

        async function renderReputationMonitorView() {
            const container = document.getElementById('aegis-reputation-view');
            if (!container) return;
            const client = appState.currentClient;
            if (!client) {
                container.innerHTML = `<div class="view-header"><div><h2>Reputation Monitor</h2></div></div>
                    <div class="empty-state"><p>Add a client to monitor how Malaysian news covers them.</p><button id="rep-add-client" class="btn btn-primary">Add a client</button></div>`;
                document.getElementById('rep-add-client')?.addEventListener('click', () => switchView('clients-view'));
                return;
            }
            container.innerHTML = `
                <div class="view-header"><div>
                    <h2>Reputation Monitor</h2>
                    <p class="text-secondary">Every stored news mention of ${escapeHtml(client.name)}, all time, grouped. Sentiment comes from the platform's AI tagging and your own corrections.</p>
                </div></div>
                <div class="card" style="margin-bottom:1rem;"><div class="card-body">
                    <p><strong>Load the all-time history.</strong> The live feeds only reach back a few weeks, so older coverage comes from the GDELT public news archive (Malaysian outlets only). It takes about five minutes (the archive is slow), you can keep using the app, and you can stop and resume. Only headlines that name ${escapeHtml(client.name)} are kept.</p>
                    <p class="text-secondary">Dates are when the archive first saw each article. The archive reads article text but we keep headlines, so a story that names the brand only in its body is not listed. This is not a full background check.</p>
                    ${canLoadHistory() ? '<button id="rep-load-history" class="btn btn-primary">Load all-time history</button>' : '<p class="text-secondary">' + historyNote() + '</p>'}
                    ${canLoadHistory() ? '<button id="rep-cancel-history" class="btn btn-outline" hidden>Stop</button>' : ''}
                    <div id="rep-progress" aria-live="polite" style="margin-top:0.75rem;"></div>
                </div></div>
                <div id="rep-results">${loadingHtml('Loading coverage…')}</div>`;
            const out = container.querySelector('#rep-results') as HTMLElement;
            // The progress region is looked up by id on every update rather than captured here: the backfill runs for minutes while the
            // person keeps using the app, and returning to this view rebuilds the markup, so a captured node could already be detached.
            const loadBtn = container.querySelector('#rep-load-history') as HTMLButtonElement | null; // absent for members
            const stopBtn = container.querySelector('#rep-cancel-history') as HTMLButtonElement | null;

            const load = async () => {
                try {
                    const d = await readApiJson(await apiFetch(`/api/reputation?clientId=${encodeURIComponent(client.id)}&years=15`));
                    if (d.error) throw new Error(d.error);
                    if (d.watchlist === null) {
                        out.innerHTML = `<div class="empty-state"><p>Set up ${escapeHtml(client.name)}'s brand names first so the monitor knows what to look for.</p><button id="rep-open-clients" class="btn btn-primary">Open Clients</button></div>`;
                        if (loadBtn) loadBtn.disabled = true;
                        document.getElementById('rep-open-clients')?.addEventListener('click', () => switchView('clients-view'));
                        return;
                    }
                    renderTimeline(out, d);
                } catch (e: any) { out.innerHTML = errorHtml('Could not load coverage: ' + e.message); }
            };

            loadBtn?.addEventListener('click', async () => {
                if (repBackfillRunning) return;
                repBackfillRunning = true; repBackfillCancel = false;
                if (loadBtn) loadBtn.disabled = true; if (stopBtn) stopBtn.hidden = false;
                const say = (msg: string, pct?: number) => {
                    const el = document.getElementById('rep-progress');
                    if (el) el.innerHTML = `<div>${escapeHtml(msg)}</div>${pct !== undefined ? `<progress max="100" value="${Math.round(pct)}" style="width:100%;" aria-label="History progress"></progress>` : ''}`;
                };
                try {
                    const r = await runHistoryBackfill(client.id, say);
                    const el = document.getElementById('rep-progress');
                    if (el) el.innerHTML = `<p class="${r.failed.length ? 'error-message' : 'success-message'}" role="status">${r.stopped ? 'Stopped. What was loaded is kept; run it again to continue. ' : ''}Added ${r.found} new articles.${r.capped ? ` ${r.capped} quarter${r.capped === 1 ? ' was' : 's were'} very busy and may have more articles than were loaded.` : ''}${r.failed.length ? ` Could not load: ${escapeHtml(r.failed.join(', '))}. Run it again to retry those.` : ''}</p>`;
                    await load();
                } catch (e: any) {
                    const el = document.getElementById('rep-progress');
                    if (el) el.innerHTML = `<p class="error-message" role="alert">${escapeHtml(e.message)}</p>`;
                } finally {
                    repBackfillRunning = false;
                    const b = document.getElementById('rep-load-history') as HTMLButtonElement | null; if (b) b.disabled = false;
                    const s = document.getElementById('rep-cancel-history') as HTMLButtonElement | null; if (s) s.hidden = true;
                }
            });
            stopBtn?.addEventListener('click', () => { repBackfillCancel = true; });
            await load();
        }

        // --- ACCOUNTS: sign-in screen, session check, user menu ---
        let closeActiveAuth: (() => void) | null = null;
        function showAuthOverlay(onSuccess: () => void, initial?: { mode: 'reset' | 'invite' | 'trial' | 'magic'; token: string }) {
            closeActiveAuth?.();
            document.getElementById('auth-overlay')?.remove();
            // An invite code typed into the landing page's "Have an invite code?" tab fills the sign-up form once.
            const landingInvite = (() => { try { const v = sessionStorage.getItem('prvail-invite'); sessionStorage.removeItem('prvail-invite'); return v ? ` value="${escapeHtml(v)}"` : ''; } catch { return ''; } })();
            // The last mode used is remembered, so the site owner lands on the passcode box every time.
            const saved = (() => { try { return localStorage.getItem('authMode'); } catch { return null; } })();
            let mode: 'login' | 'signup' | 'admin' | 'forgot' | 'reset' | 'invite' | 'mfa' | 'magic' | 'magicwait' = initial ? (initial.mode === 'trial' ? 'signup' : initial.mode === 'magic' ? 'magicwait' : initial.mode) : saved === 'admin' || saved === 'signup' ? saved : 'login';
            const overlay = document.createElement('div');
            overlay.id = 'auth-overlay';
            document.body.appendChild(overlay);

            // Make the page behind the dialog inert (not focusable or readable), trap Tab inside, and let Escape close it.
            const trigger = document.activeElement as HTMLElement | null;
            const behind = ['landing-page', 'app-container'].map(id => document.getElementById(id)).filter(Boolean) as HTMLElement[];
            behind.forEach(el => el.setAttribute('inert', ''));
            const onKey = (e: KeyboardEvent) => {
                if (e.key === 'Escape') { e.preventDefault(); closeOverlay(true); return; }
                if (e.key !== 'Tab') return;
                const items = Array.from(overlay.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea')).filter(el => el.offsetParent !== null);
                if (!items.length) return;
                const first = items[0], last = items[items.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            };
            const closeOverlay = (restoreFocus = false) => {
                behind.forEach(el => el.removeAttribute('inert'));
                document.removeEventListener('keydown', onKey, true);
                overlay.remove();
                closeActiveAuth = null;
                if (restoreFocus) trigger?.focus();
            };
            document.addEventListener('keydown', onKey, true);
            closeActiveAuth = () => closeOverlay(false);

            const titles: { [k: string]: string } = { magic: 'Sign in with an email link', login: 'Sign in to PRVAIL', signup: 'Create your account', admin: 'Admin access', forgot: 'Reset your password', reset: 'Choose a new password', invite: 'Join your team', mfa: 'Enter your code' };
            const blurbs: { [k: string]: string } = {
                login: 'Welcome back.',
                magic: 'Enter your email address and we will send you a link that signs you in. No password needed.',
                signup: 'Your organisation gets its own private workspace.',
                admin: 'Enter the admin passcode. This device will be remembered for 30 days.',
                forgot: 'Enter your email address and we will send you a link to choose a new password.',
                reset: 'Pick a new password. You will be signed out on your other devices.',
                invite: '',
                mfa: 'Open your authenticator app and enter the 6-digit code, or use one of your recovery codes.',
            };
            let mfaToken = '';                                 // proves the password step succeeded; used by the code step
            let notice = '';                                   // a success or info message shown above the form
            let inviteInfo: { email: string; orgName: string } | null = null;
            const resetToken = initial?.mode === 'reset' ? initial.token : '';
            const inviteToken = initial?.mode === 'invite' ? initial.token : '';
            const trialToken = initial?.mode === 'trial' ? initial.token : '';

            const field = (id: string, label: string, attrs: string, hint = '') =>
                `<div class="form-control"><label for="${id}">${label}</label><input id="${id}" class="input input-bordered w-full" ${attrs}>${hint ? `<small class="text-secondary">${hint}</small>` : ''}</div>`;

            const render = () => {
                const signup = mode === 'signup', admin = mode === 'admin', forgot = mode === 'forgot', reset = mode === 'reset', invite = mode === 'invite', mfa = mode === 'mfa', magic = mode === 'magic';
                if (mode === 'magicwait') {
                    overlay.innerHTML = '<div class="auth-card card" role="dialog" aria-modal="true" aria-labelledby="auth-title"><div class="card-body"><h2 id="auth-title">Signing you in…</h2><p class="text-secondary" role="status">Checking your sign-in link.</p></div></div>';
                    return;
                }
                const fields =
                    mfa ? field('auth-mfa', 'Code', 'autocomplete="one-time-code" inputmode="numeric" maxlength="11" required')
                    : magic ? field('auth-email', 'Email', 'type="email" autocomplete="email" required')
                    : admin ? field('auth-passcode', 'Passcode', 'type="password" autocomplete="off" inputmode="numeric" required')
                    : forgot ? field('auth-email', 'Email', 'type="email" autocomplete="email" required')
                    : reset ? field('auth-password', 'New password', 'type="password" autocomplete="new-password" required', 'At least 10 characters.') + field('auth-password2', 'Confirm new password', 'type="password" autocomplete="new-password" required')
                    : invite ? field('auth-name', 'Your name', 'autocomplete="name" maxlength="80"') + field('auth-password', 'Choose a password', 'type="password" autocomplete="new-password" required', 'At least 10 characters.')
                    : (signup ? '<div class="auth-row">' + field('auth-name', 'Your name', 'autocomplete="name" maxlength="80"') + field('auth-org', 'Organisation', 'autocomplete="off" maxlength="80" required') + '</div>' : '')
                        + field('auth-email', 'Email', 'type="email" autocomplete="email" required')
                        + field('auth-password', 'Password', `type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required`, signup ? 'At least 10 characters.' : '')
                        + (signup && trialToken ? '<p class="success-message">You have been invited to a free trial. Your account will work for a few days.</p>' : '')
                            + (signup && !trialToken ? (landingInvite ? field('auth-code', 'Invite code', 'autocomplete="off"' + landingInvite) : '<details class="auth-invite"><summary>Have an invite code?</summary>' + field('auth-code', 'Invite code', 'autocomplete="off"') + '</details>') : '')
                            + (signup ? '<div id="auth-turnstile" class="form-control" hidden></div>' : '')
                    + (signup ? '<div class="form-control auth-consent"><label><input id="auth-consent" type="checkbox" required><span>I agree to the <a href="/terms.html" target="_blank" rel="noopener">Terms of Service</a> and the <a href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>. PRVAIL will process my personal data under Malaysia’s Personal Data Protection Act 2010 to run my account and provide the service.<span class="text-secondary" lang="ms">Saya bersetuju dengan Terma Perkhidmatan dan Dasar Privasi. PRVAIL akan memproses data peribadi saya di bawah Akta Perlindungan Data Peribadi 2010 untuk mengurus akaun saya dan menyediakan perkhidmatan.</span></span></label><label><input id="auth-marketing" type="checkbox" style="margin-top:0.25rem;"><span>Send me product updates <span class="text-secondary">(optional)</span></span></label></div>' : '');
                const blurb = invite ? (inviteInfo ? `You were invited to join <strong>${escapeHtml(inviteInfo.orgName)}</strong> as ${escapeHtml(inviteInfo.email)}.` : 'Checking your invitation…') : escapeHtml(blurbs[mode] || '');
                const submitLabel = mfa ? 'Verify' : magic ? 'Email me the link' : admin ? 'Enter' : signup ? 'Create account' : forgot ? 'Send reset link' : reset ? 'Save new password' : invite ? 'Join and sign in' : 'Sign in';
                overlay.innerHTML = `
                    <div class="auth-card card" role="dialog" aria-modal="true" aria-labelledby="auth-title">
                        <div class="card-body">
                            ${(mode === 'login' || mode === 'signup') && !trialToken ? `<div class="auth-tabs" role="tablist" aria-label="Account"><button type="button" role="tab" class="auth-tab${mode === 'login' ? ' is-on' : ''}" aria-selected="${mode === 'login'}" data-mode="login">Sign in</button><button type="button" role="tab" class="auth-tab${mode === 'signup' ? ' is-on' : ''}" aria-selected="${mode === 'signup'}" data-mode="signup">Create account</button></div>` : ''}
                            <h2 id="auth-title">${titles[mode]}</h2>
                            <p class="text-secondary">${blurb}</p>
                            ${notice ? `<p class="success-message" role="status">${escapeHtml(notice)}</p>` : ''}
                            <form id="auth-form" novalidate>
                                ${fields}
                                <p id="auth-error" class="error-message" role="alert" style="min-height:1.2em;"></p>
                                <button id="auth-submit" class="btn btn-primary" type="submit" style="width:100%;" ${invite && !inviteInfo ? 'disabled' : ''}>${submitLabel}</button>
                            </form>
                            ${mode === 'login' ? '<div id="auth-google" hidden><p class="auth-or text-secondary" aria-hidden="true">or</p><div id="auth-google-btn" style="display:flex;justify-content:center;"></div><p class="text-secondary" style="font-size:0.8rem;text-align:center;margin-top:0.5rem;">For accounts that already exist. New accounts start from an invitation.</p></div>' : ''}
                            <p class="auth-links">
                                ${mode === 'login' ? '<button type="button" class="link-button" data-mode="forgot">Forgot password?</button>' : ''}
                                ${mode === 'login' ? '<button type="button" class="link-button" data-mode="magic">Email me a sign-in link</button>' : ''}
                                ${mode !== 'login' && !trialToken ? '<button type="button" class="link-button" data-mode="login">Sign in with email</button>' : ''}
                                ${mode !== 'signup' && !invite && !reset ? '<button type="button" class="link-button" data-mode="signup">Create an account</button>' : ''}
                                ${mode !== 'admin' && !invite && !reset && !forgot && !trialToken ? '<button type="button" class="link-button" data-mode="admin">Admin passcode</button>' : ''}
                            </p>
                        </div>
                    </div>`;
                overlay.querySelectorAll('[data-mode]').forEach(a => a.addEventListener('click', (e) => {
                    e.preventDefault();
                    mode = (a as HTMLElement).dataset.mode as typeof mode;
                    notice = '';
                    if (mode === 'login' || mode === 'signup' || mode === 'admin') { try { localStorage.setItem('authMode', mode); } catch { /* not remembered */ } }
                    render();
                }));
                if (signup) loadTurnstile();
                if (mode === 'login') loadGoogle();
                (document.getElementById(mfa ? 'auth-mfa' : admin ? 'auth-passcode' : (signup || invite) ? 'auth-name' : reset ? 'auth-password' : 'auth-email') as HTMLInputElement | null)?.focus();
                document.getElementById('auth-form')!.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value || '';
                    const err = document.getElementById('auth-error')!;
                    const say = (m: string) => { err.textContent = m; err.setAttribute('role', 'alert'); err.scrollIntoView?.({ block: 'center' }); };
                    const btn = document.getElementById('auth-submit') as HTMLButtonElement;
                    err.textContent = '';
                    if (signup && !(document.getElementById('auth-consent') as HTMLInputElement | null)?.checked) { say('Please accept the Terms of Service and Privacy Policy to continue.'); return; }
                    const tsToken = (document.querySelector('#auth-turnstile input[name="cf-turnstile-response"]') as HTMLInputElement | null)?.value || '';
                    const tsBox = document.getElementById('auth-turnstile');
                    if (signup && tsBox && !tsBox.hidden && !tsToken) { say('Please wait for the bot check to finish, then try again.'); return; }
                    if (reset && val('auth-password') !== val('auth-password2')) { say('The two passwords do not match.'); return; }
                    btn.disabled = true;
                    try {
                        const url = mfa ? '/api/auth/mfa' : magic ? '/api/auth/magic' : admin ? '/api/auth/admin' : signup ? '/api/auth/signup' : forgot ? '/api/auth/forgot' : reset ? '/api/auth/reset' : invite ? '/api/auth/accept-invite' : '/api/auth/login';
                        const payload = mfa
                            ? { mfaToken, code: val('auth-mfa') }
                            : magic
                            ? { email: val('auth-email') }
                            : admin
                            ? { passcode: val('auth-passcode') }
                            : signup
                                ? { name: val('auth-name'), orgName: val('auth-org'), email: val('auth-email'), password: val('auth-password'), code: val('auth-code'), acceptTerms: true, marketing: !!(document.getElementById('auth-marketing') as HTMLInputElement | null)?.checked, trial: trialToken || undefined, turnstile: tsToken || undefined }
                                : forgot ? { email: val('auth-email') }
                                : reset ? { token: resetToken, password: val('auth-password') }
                                : invite ? { token: inviteToken, name: val('auth-name'), password: val('auth-password') }
                                : { email: val('auth-email'), password: val('auth-password') };
                        const res = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                        const data = await res.json();
                        if (!res.ok || data.error) {
                            if (mfa && data.code === 'mfa_expired') { mode = 'login'; notice = 'That sign-in timed out. Please sign in again.'; render(); return; }
                            say(data.error || 'Something went wrong. Try again.'); btn.disabled = false; if (signup) resetTurnstile(); return;
                        }
                        if (data.mfaRequired) { mfaToken = data.mfaToken; mode = 'mfa'; notice = ''; render(); return; }
                        if (magic) { notice = data.message || 'If an account exists for that email, a sign-in link is on its way.'; btn.disabled = false; render(); return; }
                        if (forgot) {
                            notice = data.message + (data.emailEnabled === false ? ' Email is not set up for this app yet, so ask your organisation owner to create a reset link for you.' : '');
                            btn.disabled = false; render(); return;
                        }
                        if (reset) { notice = data.message || 'Password updated. Sign in with your new password.'; mode = 'login'; render(); return; }
                        authState.user = data.user; authState.org = data.org; authState.role = data.role;
                        try { sessionStorage.removeItem('prvail-trial-token'); } catch { /* nothing to clear */ }
                        try { const me = await (await apiFetch('/api/auth/me')).json(); if (me.authenticated) authState.org = me.org; } catch { /* the sign-in response already has the basics */ }
                        if (!invite) { try { localStorage.setItem('authMode', mode); } catch { /* not remembered */ } }
                        closeOverlay(false);
                        onSuccess();
                    } catch {
                        say('Could not reach the server. Check your connection and try again.');
                        btn.disabled = false;
                        if (signup) resetTurnstile();
                    }
                });
            };
            // Sign in with Google (only for accounts that already exist). The token Google hands over is checked by the server at /api/auth/google.
            const redeemMagic = async () => {
                try {
                    const res = await apiFetch('/api/auth/magic', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: initial?.token || '' }) });
                    const data = await res.json();
                    if (!res.ok || data.error) { mode = 'login'; notice = data.error || 'That sign-in link did not work. Request a new one.'; render(); return; }
                    if (data.mfaRequired) { mfaToken = data.mfaToken; mode = 'mfa'; notice = ''; render(); return; }
                    authState.user = data.user; authState.org = data.org; authState.role = data.role;
                    try { const me = await (await apiFetch('/api/auth/me')).json(); if (me.authenticated) authState.org = me.org; } catch { /* the sign-in response already has the basics */ }
                    closeOverlay(false);
                    onSuccess();
                } catch { mode = 'login'; notice = 'Could not reach the server. Check your connection and request the link again.'; render(); }
            };
            const googleDone = async (resp: any) => {
                const say = (m: string) => { const el = document.getElementById('auth-error'); if (el) el.textContent = m; };
                try {
                    const res = await apiFetch('/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: resp && resp.credential }) });
                    const data = await res.json();
                    if (!res.ok || data.error) { say(data.error || 'Google sign-in did not work. Try again.'); return; }
                    if (data.mfaRequired) { mfaToken = data.mfaToken; mode = 'mfa'; notice = ''; render(); return; }
                    authState.user = data.user; authState.org = data.org; authState.role = data.role;
                    try { const me = await (await apiFetch('/api/auth/me')).json(); if (me.authenticated) authState.org = me.org; } catch { /* the sign-in response already has the basics */ }
                    closeOverlay(false);
                    onSuccess();
                } catch { say('Could not reach the server. Check your connection and try again.'); }
            };
            const loadGoogle = async () => {
                const box = document.getElementById('auth-google');
                if (!box) return;
                try {
                    const cfg = await (await fetch('/api/auth/config')).json();
                    if (!cfg.googleClientId) return;
                    if (!(window as any).google?.accounts?.id) {
                        await new Promise<void>((resolve, reject) => {
                            const el = document.createElement('script');
                            el.src = 'https://accounts.google.com/gsi/client';
                            el.async = true; el.onload = () => resolve(); el.onerror = () => reject(new Error('google script'));
                            document.head.appendChild(el);
                        });
                    }
                    const g = (window as any).google.accounts.id;
                    g.initialize({ client_id: cfg.googleClientId, callback: googleDone, auto_select: false, cancel_on_tap_outside: true });
                    const slot = document.getElementById('auth-google-btn');
                    if (!slot || mode !== 'login') return;
                    g.renderButton(slot, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: 300, logo_alignment: 'left' });
                    box.hidden = false;
                } catch (e) { console.error('Google sign-in could not load', e); }
            };
            render();
            if (initial?.mode === 'magic') redeemMagic();
            if (invite_pending()) {
                (async () => {
                    try {
                        const r = await apiFetch(`/api/auth/accept-invite?token=${encodeURIComponent(inviteToken)}`);
                        const d = await r.json().catch(() => ({} as any));
                        if (!r.ok || d.error || !d.email) throw new Error(d.error || 'invalid');
                        inviteInfo = d;
                    } catch (e: any) {
                        notice = e?.message && e.message !== 'invalid' ? e.message : 'This invitation is invalid, expired or already used.';
                        mode = 'login';
                    }
                    render();
                })();
            }
            function invite_pending() { return mode === 'invite' && !!inviteToken; }
        }

        /** Reads one-time links from the address (?reset=, ?invite=, ?verify=), then removes them so tokens do not linger in history. */
        function takeEmailLinks(): { reset?: string; invite?: string; verify?: string; trial?: string; magic?: string } {
            const params = new URLSearchParams(location.search);
            const out: { reset?: string; invite?: string; verify?: string; trial?: string; magic?: string } = {};
            for (const k of ['reset', 'invite', 'verify', 'trial', 'magic'] as const) { const v = params.get(k); if (v) { out[k] = v; params.delete(k); } }
            if (out.reset || out.invite || out.verify || out.trial || out.magic) {
                const qs = params.toString();
                try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch { /* ignore */ }
            }
            try { if (out.trial) sessionStorage.setItem('prvail-trial-token', out.trial); else { const kept = sessionStorage.getItem('prvail-trial-token'); if (kept) out.trial = kept; } } catch { /* private mode: the link still works once */ }
            return out;
        }

        /** Resolves once the visitor has a valid session, showing the sign-in screen if they do not. */
        let emailLinkOpened = false;
        async function ensureSignedIn(): Promise<void> {
            const links = takeEmailLinks();
            if (links.verify) {
                try {
                    const r = await apiFetch('/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: links.verify }) });
                    const d = await r.json();
                    showToast(r.ok && !d.error ? 'Email confirmed. Thank you.' : (d.error || 'That confirmation link is not valid.'), r.ok && !d.error ? 'success' : 'error');
                } catch { showToast('Could not confirm your email. Try the link again.', 'error'); }
            }
            const initial = links.magic ? { mode: 'magic' as const, token: links.magic } : links.reset ? { mode: 'reset' as const, token: links.reset } : links.invite ? { mode: 'invite' as const, token: links.invite } : links.trial ? { mode: 'trial' as const, token: links.trial } : undefined;
            if (!initial) {
                try {
                    const me = await (await apiFetch('/api/auth/me')).json();
                    if (me.authenticated) { authState.user = me.user; authState.org = me.org; authState.role = me.role; if (trialLeft() === 'ended') showTrialEnded(); return; }
                } catch { /* fall through to the sign-in screen */ }
            }
            await new Promise<void>(resolve => showAuthOverlay(resolve, initial));
        }

        /** Beta feedback: a small button on every screen opens a short form. What is written is saved with the screen the person was on. */
        function ensureFeedbackButton() {
            if (document.getElementById('feedback-open')) return;
            const dlg = document.createElement('dialog');
            dlg.id = 'feedback-dialog'; dlg.className = 'feedback-dialog';
            dlg.innerHTML = `<form method="dialog" id="feedback-form"><h3>Tell us what you think</h3>
                <p class="text-secondary">What helped, what confused you, what is missing. A few words is enough.</p>
                <div class="form-control"><label for="fb-rating">How useful is this so far?</label><select id="fb-rating" class="select select-bordered w-full"><option value="">Choose</option><option value="5">5 - very useful</option><option value="4">4</option><option value="3">3</option><option value="2">2</option><option value="1">1 - not useful</option></select></div>
                <div class="form-control"><label for="fb-message">Your feedback</label><textarea id="fb-message" class="textarea textarea-bordered w-full" rows="5" maxlength="2000" required></textarea></div>
                <p class="error-message" id="fb-error" hidden></p>
                <div class="feedback-dialog__actions"><button type="button" class="btn btn-outline" id="fb-cancel">Cancel</button><button type="submit" class="btn btn-primary" id="fb-send">Send feedback</button></div></form>`;
            document.body.append(dlg);
            const screenName = () => { const v = [...document.querySelectorAll('.view')].find((x) => !x.classList.contains('view-hidden')); return v ? v.id : ''; };
            const openFeedback = () => { (document.getElementById('fb-error') as HTMLElement).hidden = true; dlg.showModal(); (document.getElementById('fb-message') as HTMLTextAreaElement).focus(); };
            // The trigger sits in the footer on a wide screen and in the menu on a phone, so it never covers a card.
            const trigger = (cls: string, label: string) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'feedback-open ' + cls; b.textContent = label;
                b.title = 'Tell us what helped, what confused you, what is missing';
                b.addEventListener('click', openFeedback);
                return b;
            };
            const footer = document.querySelector('.app-footer');
            if (footer) { const b = trigger('feedback-open--footer', 'Feedback'); b.id = 'feedback-open'; footer.insertBefore(b, footer.querySelector('.app-footer__sep')); }
            const nav = document.querySelector('.sidebar__nav');
            if (nav) { const b = trigger('feedback-open--menu', 'Send feedback'); if (!footer) b.id = 'feedback-open'; nav.appendChild(b); }
            document.getElementById('fb-cancel')?.addEventListener('click', () => dlg.close());
            document.getElementById('feedback-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const msg = (document.getElementById('fb-message') as HTMLTextAreaElement).value.trim(), rating = (document.getElementById('fb-rating') as HTMLSelectElement).value;
                const err = document.getElementById('fb-error') as HTMLElement, send = document.getElementById('fb-send') as HTMLButtonElement;
                send.disabled = true;
                try {
                    const out = await readApiJson(await apiFetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: msg, rating: rating || undefined, screen: screenName() }) }));
                    if (out.error) throw new Error(out.error);
                    (document.getElementById('fb-message') as HTMLTextAreaElement).value = ''; dlg.close(); showToast('Thank you. We read every message.', 'success');
                } catch (ex: any) { err.textContent = ex.message || 'Could not send. Try again.'; err.hidden = false; }
                send.disabled = false;
            });
        }

        /** Site admin only: what testers wrote, newest first. */
        async function renderFeedbackCard(el: HTMLElement) {
            el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Tester feedback</h3></div><div class="card-body"><div class="spinner"></div></div></div>`;
            try {
                const out = await readApiJson(await apiFetch('/api/feedback'));
                if (out.error) throw new Error(out.error);
                const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
                const rows = (out.feedback as any[]).map((f) => `<tr><td>${when(f.createdAt)}</td><td><strong>${escapeHtml(f.email || '')}</strong><div class="text-secondary">${escapeHtml(f.screen || '')}</div></td><td>${f.rating ? f.rating + '/5' : ''}</td><td>${escapeHtml(f.message)}</td></tr>`).join('');
                const rated = (out.feedback as any[]).filter((f) => f.rating);
                const avg = rated.length ? (rated.reduce((s, f) => s + f.rating, 0) / rated.length).toFixed(1) : '';
                el.innerHTML = `<div class="card"><div class="card-body pb-0"><h3>Tester feedback (${out.feedback.length})</h3>${avg ? `<p class="text-secondary">Average usefulness ${avg} of 5 from ${rated.length} rating${rated.length === 1 ? '' : 's'}.</p>` : ''}</div><div class="card-body">${rows ? `<table class="data-table"><thead><tr><th>When</th><th>Who and where</th><th>Rating</th><th>What they wrote</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="text-secondary">Nothing yet. The Feedback button is on every screen.</p>'}</div></div>`;
            } catch (e: any) { el.innerHTML = `<div class="card"><div class="card-body"><p class="error-message">Could not load feedback: ${escapeHtml(e.message)}</p></div></div>`; }
        }

        function renderUserMenu() {
            ensureFeedbackButton();
            const el = document.getElementById('user-menu-container');
            if (!el || !authState.user) return;
            const unverified = authState.user.emailVerified === false;
            el.innerHTML = `<span class="user-menu__who" title="${escapeHtml(authState.user.email)}">${escapeHtml(authState.user.name || authState.user.email)} · ${escapeHtml(authState.org?.name || '')}${authState.role === 'viewer' ? ' · Read-only' : ''}</span>${trialLeft() ? '<span class="badge badge-ghost" title="This is a trial account">Trial · ' + trialLeft() + '</span>' : ''}${unverified ? '<button id="verify-resend-button" class="btn btn-outline" type="button" title="Some features stay locked until you confirm your email">Confirm email</button>' : ''}${'<button type="button" class="btn btn-outline" data-install-app hidden title="Install PRVAIL as an app on this device">Install app</button>'}<button id="logout-button" class="btn btn-outline" type="button">Sign out</button>`;
            const resend = async () => {
                const r = await apiFetch('/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resend: true }) });
                const d = await r.json();
                showToast(r.ok && !d.error ? 'Confirmation email sent. Check your inbox.' : (d.error || 'Could not send the email.'), r.ok && !d.error ? 'success' : 'error');
            };
            const logout = async () => {
                try { await apiFetch('/api/auth/logout', { method: 'POST' }); } finally { location.reload(); }
            };
            document.getElementById('verify-resend-button')?.addEventListener('click', resend);
            document.getElementById('logout-button')?.addEventListener('click', logout);

            // On a phone the header has no room for these, so the same controls sit at the bottom of the menu drawer (see .sidebar__account).
            const acct = document.getElementById('nav-account');
            if (acct) {
                // One quiet row at the foot of the menu: who is signed in and which workspace, with a sign-out icon. Anything that needs attention (a trial,
                // an unconfirmed email) and the install pill sit above it, and only when they apply.
                acct.innerHTML = `${trialLeft() ? '<span class="badge badge-ghost">Trial · ' + trialLeft() + '</span>' : ''}${unverified ? '<button id="nav-verify-resend" class="nav-pill" type="button">Confirm email</button>' : ''}<button type="button" class="nav-pill nav-install" data-install-app hidden title="Install PRVAIL as an app on this device">Install app</button><div class="nav-account__row"><div class="nav-account__who"><strong>${escapeHtml(authState.user.name || authState.user.email)}</strong><div class="text-secondary">${escapeHtml(authState.org?.name || '')}${authState.role === 'viewer' ? ' · Read-only' : ''}</div></div><button id="nav-logout-button" class="nav-account__out" type="button" aria-label="Sign out" title="Sign out"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg></button></div>`;
                document.getElementById('nav-verify-resend')?.addEventListener('click', resend);
                document.getElementById('nav-logout-button')?.addEventListener('click', logout);
            }
        }

        /** Shown when a trial has ended: nothing else in the app works, so say so plainly and offer sign-out. */
        function showTrialEnded() {
            if (document.getElementById('trial-ended-overlay')) return;
            const o = document.createElement('div');
            o.id = 'trial-ended-overlay';
            o.setAttribute('style', 'position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; background:var(--bg-primary, #111); padding:1rem;');
            o.innerHTML = `<div class="auth-card card" role="alertdialog" aria-modal="true" aria-labelledby="trial-ended-title"><div class="card-body">
                <h2 id="trial-ended-title">Your trial has ended</h2>
                <p class="text-secondary">Thank you for trying PRVAIL. Your work is saved. Get in touch to keep using it and we will reopen your account.</p>
                <button id="trial-ended-signout" class="btn btn-primary" style="width:100%;">Sign out</button>
            </div></div>`;
            document.body.appendChild(o);
            document.getElementById('trial-ended-signout')?.addEventListener('click', async () => { try { await apiFetch('/api/auth/logout', { method: 'POST' }); } finally { location.reload(); } });
        }
        authState.onTrialEnded = showTrialEnded;
        window.addEventListener('prvail-readonly', (e) => showToast(String((e as CustomEvent).detail || 'Your role is read-only.'), 'error'));

        // If a session expires mid-use, ask the user to sign in again and refresh what they were looking at.
        authState.onAuthRequired = () => {
            if (document.getElementById('auth-overlay')) return;
            showAuthOverlay(() => { renderUserMenu(); switchView(getActiveView()); });
        };

        // --- UI Rendering & App Initialization ---
        const viewRenderers: { [key: string]: () => void } = {
            'dashboard-overview-view': renderDashboardView,
            'nusapulse-map-view': renderRegionalMapView,
            'nusapulse-insights-view': renderSectorInsightsView,
            'aegis-reputation-view': renderReputationMonitorView,
            'duediligence-vetting-view': renderEntitySearchView,
            'veritas-integrity-view': renderVeritasIntegrityView,
            'veritas-claim-view': renderClaimCheckView,
            'aegis-3r-view': () => { const el = document.getElementById('aegis-3r-view'); if (el) void renderR3View(el); },
            ...Object.fromEntries((['calendar', 'performance', 'competitors', 'ideas'] as MarketingTab[]).map((t) => ['marketing-' + t + '-view', () => {
                const el = document.getElementById('marketing-' + t + '-view');
                if (el) void renderMarketingInsightsView(el, t, { orgName: () => authState.org?.name || '', pdf: (m) => runDataReport(document.createElement('button'), () => { const now = new Date(); buildCampaignPdf(jspdf.jsPDF, { ...m, org: authState.org?.name || '', reference: reportReference(now), generated: formatStamp(now) }).save(reportFileName('Campaign Performance', m.client, now)); }) });
            }])),
            'veritas-cases-view': () => { const el = document.getElementById('veritas-cases-view'); if (el) void renderCasesView(el); },
            'signal-feed-view': renderSignalFeedView,
            'signal-audio-view': renderAudioView,
            'signal-video-view': () => renderAudioView({ containerId: 'signal-video-view', videoOnly: true }),
            'attention-view': () => { const el = document.getElementById('attention-view'); if (el) void renderAttentionView(el); },
            'signal-clippings-view': () => { const el = document.getElementById('signal-clippings-view'); if (el) void renderClippingsView(el, appState.clients.map((c) => ({ id: c.id, name: c.name }))); },
            'signal-image-analysis-view': renderSignalImageAnalysisView,
            'amplify-comms-view': renderAmplifyCommsView,
            'clients-view': renderClientsView,
            // --- NEW VIEWS ---
            'veritas-deepfake-view': renderVeritasDeepfakeView,
            'aegis-scenario-view': renderAegisScenarioView,
            'amplify-campaign-view': renderAmplifyCampaignView,
            'engage-prep-view': renderEngagePrepView,
            'engage-newsroom-view': renderNewsroomView,
            'workspace-workflow-view': () => renderWorkflowView(),
            'marketing-view': () => renderMarketingView(),
            'dashboard-assistant-view': renderAssistantView,
            'amplify-composer-view': renderAmplifyComposerView,
            'client-coverage-view': renderClientCoverageView,
            'client-portfolio-view': () => renderPortfolioView(),
            'team-members-view': renderTeamView,
            'workspace-feeds-view': renderFeedsView,
            'outreach-contacts-view': renderOutreachContactsView,
            'outreach-pitches-view': renderOutreachPitchesView,
            'measure-objectives-view': renderMeasureObjectivesView,
            'measure-indicators-view': renderIndicatorsView,
            'measure-methodology-view': renderMeasureMethodologyView,
        };

        function getActiveView(): string {
             const activeLink = document.querySelector('.sub-nav-item.active');
             return activeLink ? activeLink.getAttribute('data-view') || 'attention-view' : 'attention-view';
        }

        function switchView(viewId: string) {
            (window as any).__prvailSwitchView = () => switchView(getActiveView());
            document.querySelectorAll('.view').forEach(v => v.classList.add('view-hidden'));
            const targetView = document.getElementById(viewId);
            if (targetView) {
                targetView.classList.remove('view-hidden');
                viewRenderers[viewId]?.();
                updateSidebar(viewId);
                if (document.querySelector('#nav-more [data-view="' + viewId + '"]')) (document.getElementById('nav-more') as HTMLDetailsElement | null)?.setAttribute('open', '');
                updateHeaderTitle(viewId);
                document.getElementById('main-content')?.focus({ preventScroll: true });
                document.dispatchEvent(new CustomEvent('prvail:view', { detail: { view: viewId } }));
                // Invalidate map size if switching to map view to fix rendering issues
                if (viewId === 'nusapulse-map-view' && appState.currentClient && appState.mapInstance) {
                     setTimeout(() => appState.mapInstance.invalidateSize(), 10);
                }
                if (viewId === 'veritas-propagation-view') {
                    requestAnimationFrame(updatePropagationLines);
                }
            }
        }

        /** Makes the sidebar usable by keyboard and assistive tech: focusable, Enter/Space to operate, expanded and current states. */
        function enhanceNavAccessibility() {
            document.querySelectorAll<HTMLElement>('.nav-item').forEach(item => {
                if (!item.hasAttribute('tabindex')) item.setAttribute('tabindex', '0');
                if (!item.getAttribute('role')) item.setAttribute('role', 'button');
                const label = item.querySelector('.nav-item__text')?.textContent?.trim();
                if (label) item.setAttribute('aria-label', label);
                item.setAttribute('aria-expanded', item.classList.contains('open') ? 'true' : 'false');
                if (!item.dataset.kbd) {
                    item.dataset.kbd = '1';
                    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.click(); } });
                    item.addEventListener('click', () => setTimeout(enhanceNavAccessibility, 0)); // refresh aria-expanded after the toggle runs
                }
            });
            document.querySelectorAll<HTMLElement>('.sub-nav-item').forEach(link => {
                if (!link.hasAttribute('href')) link.setAttribute('href', '#'); // makes it a real, focusable link; clicks already preventDefault
                if (link.classList.contains('active')) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
            });
        }

        function updateSidebar(activeView: string) {
            document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active-parent', 'open'));
            document.querySelectorAll('.sub-nav-list').forEach(list => list.classList.remove('open'));
            document.querySelectorAll('.sub-nav-item').forEach(item => item.classList.remove('active'));

            const activeItem = document.querySelector(`.sub-nav-item[data-view="${activeView}"]`);
            if (activeItem) {
                activeItem.classList.add('active');
                const parentList = activeItem.closest('.sub-nav-list');
                if (parentList) {
                    parentList.classList.add('open');
                    const parentNavItem = parentList.previousElementSibling;
                    parentNavItem?.classList.add('active-parent', 'open');
                }
            } else if (activeView === 'clients-view') {
                // No specific sidebar item is active for client management
            }
            enhanceNavAccessibility();
        }
        
        function updateHeaderTitle(viewId: string) {
            const titleEl = document.getElementById('view-title');
            const navItem = document.querySelector(`.sub-nav-item[data-view="${viewId}"]`);
            if (titleEl && navItem) {
                titleEl.textContent = (navItem as HTMLElement).dataset.title || navItem.textContent;
            } else if (titleEl && viewId === 'clients-view') {
                 titleEl.textContent = 'Client Management';
            }
        }

        function updateClientSwitcher() {
            const container = document.getElementById('client-switcher-container');
            if (!container) return;
            
            if (!appState.currentClient) {
                container.innerHTML = `<button id="go-to-clients-btn" class="btn btn-outline">Add Client</button>`;
                document.getElementById('go-to-clients-btn')?.addEventListener('click', () => switchView('clients-view'));
                return;
            }

            const listItems = appState.clients.map(client => {
                const logoContent = safeLogo(client.logoUrl)
                    ? `<img src="${safeLogo(client.logoUrl)}" alt="${escapeHtml(client.name)} logo">`
                    : escapeHtml(getInitials(client.name));
                return `
                <li class="client-switcher__item ${client.id === appState.currentClientId ? 'active' : ''}" data-client-id="${escapeHtml(client.id)}">
                    <div class="client-switcher__logo">${logoContent}</div>
                    <span>${escapeHtml(client.name)}</span>
                </li>
            `}).join('');
            
            const currentClientLogo = safeLogo(appState.currentClient.logoUrl)
                ? `<img src="${safeLogo(appState.currentClient.logoUrl)}" alt="${escapeHtml(appState.currentClient.name)} logo">`
                : escapeHtml(getInitials(appState.currentClient.name));

            container.innerHTML = `
                <div class="client-switcher" id="client-switcher">
                    <div class="client-switcher__display" id="client-switcher-display">
                        <div class="client-switcher__logo">${currentClientLogo}</div>
                        <div class="client-switcher__info">
                            <div class="client-switcher__name">${escapeHtml(appState.currentClient.name)}</div>
                            <div class="client-switcher__label">Current client</div>
                        </div>
                         <svg class="client-switcher__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                    </div>
                    <div class="client-switcher__dropdown" id="client-switcher-dropdown">
                        <div class="client-switcher__dropdown-header">Switch Client</div>
                        <ul class="client-switcher__list">
                           ${listItems}
                           <li class="client-switcher__item client-switcher__item--empty" id="manage-clients-link">Manage Clients</li>
                        </ul>
                    </div>
                </div>
            `;
            
            const switcher = document.getElementById('client-switcher');
            const display = document.getElementById('client-switcher-display');
            display?.addEventListener('click', () => switcher?.classList.toggle('open'));

            document.querySelectorAll('.client-switcher__item').forEach(item => {
                item.addEventListener('click', (e) => {
                    const clientId = (e.currentTarget as HTMLElement).dataset.clientId;
                    if (clientId && clientId !== appState.currentClientId) {
                        appState.currentClientId = clientId;
                        updateCurrentClient();
                        updateClientSwitcher();
                        switchView(getActiveView()); // Refresh current view with new client data
                    }
                    switcher?.classList.remove('open');
                });
            });
            
            document.getElementById('manage-clients-link')?.addEventListener('click', () => {
                switchView('clients-view');
                switcher?.classList.remove('open');
            });
            
            // Close dropdown if clicked outside
            document.addEventListener('click', (e) => {
                if (!switcher?.contains(e.target as Node)) {
                    switcher?.classList.remove('open');
                }
            });
        }
        
        function renderAppStructure() {
            if (!appContainer) return;
            appContainer.innerHTML = `
                <a class="skip-link" href="#main-content">Skip to the content</a>
                <div class="nav-backdrop" id="nav-backdrop" aria-hidden="true"></div>
                <aside class="sidebar" id="sidebar" aria-label="Side navigation">
                    <div class="sidebar__header">
                        <div class="sidebar__title-container">
                            <div class="sidebar__logo-wrapper">
                                <img class="sidebar__logo" src="/logo.png?v=1" alt="PRVAIL" width="360" height="212">
                            </div>
                            <span class="sidebar__tagline">Comms Intelligence</span>
                        </div>
                        <button type="button" id="sidebar-collapse" class="sidebar__collapse" aria-label="Collapse side navigation" aria-expanded="true" aria-controls="sidebar"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg></button>
                    </div>
                    <button type="button" class="sidebar__search" data-open-palette aria-label="Search and jump"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><span class="sidebar__search-text">Search</span><kbd>Ctrl K</kbd></button>
                    <nav class="sidebar__nav">
                        <div class="nav-pillar">
                            <div class="nav-item active-parent open" data-parent="dashboard">
                                <div class="nav-item__content">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>
                                    <span class="nav-item__text">Dashboard</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                            <ul class="sub-nav-list open">
                                <li><a class="sub-nav-item active" data-view="attention-view">Today</a></li>
                                <li><a class="sub-nav-item" data-view="dashboard-overview-view">This week</a></li>
                                <li><a class="sub-nav-item" data-view="client-coverage-view">Client Coverage</a></li>
                                <li><a class="sub-nav-item" data-view="client-portfolio-view">All Clients</a></li>
                            </ul>
                        </div>
                        <div class="nav-group" role="presentation">Intelligence</div>
                        <div class="nav-pillar">
                            <div class="nav-item" data-parent="signal">
                                <div class="nav-item__content">
                                     <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12H2a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h2.5"/><path d="M15 13.1c.9-1.3 1.5-2.9 1.5-4.6 0-4.1-3.3-7.5-7.5-7.5S1.5 4.4 1.5 8.5c0 1.7.6 3.3 1.5 4.6L7 17v3.5a1.5 1.5 0 0 0 3 0V17l3.5-3.9Z"/><path d="M12.5 6.5A2.5 2.5 0 0 1 15 9"/><path d="M18.5 3.5A6.5 6.5 0 0 1 22 10"/></svg>
                                    <span class="nav-item__text">Monitor</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                            <ul class="sub-nav-list">
                                <li><a class="sub-nav-item" data-view="signal-feed-view">Real-Time Feed</a></li>
                                <li><a class="sub-nav-item" data-view="signal-clippings-view">Clippings</a></li>
                                <li><a class="sub-nav-item" data-view="signal-audio-view">Audio Coverage</a></li>
                                <li><a class="sub-nav-item" data-view="signal-video-view">Video Analysis</a></li>
                                <li><a class="sub-nav-item" data-view="signal-image-analysis-view">Image Analysis</a></li>
                                <li><a class="sub-nav-item" data-view="nusapulse-map-view">Regional Map</a></li>
                                <li><a class="sub-nav-item" data-view="nusapulse-insights-view">Sector Analysis</a></li>
                            </ul>
                        </div>
                        <div class="nav-pillar">
                            <div class="nav-item" data-parent="veritas">
                                <div class="nav-item__content">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
                                    <span class="nav-item__text">Verify</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                             <ul class="sub-nav-list">
                                <li><a class="sub-nav-item" data-view="veritas-claim-view">Claim Check</a></li>
                                <li><a class="sub-nav-item" data-view="veritas-deepfake-view">Deepfake Detection</a></li>
                                <li><a class="sub-nav-item" data-view="veritas-cases-view">Case Files</a></li>
                                <li><a class="sub-nav-item" data-view="veritas-integrity-view">Risk summary</a></li>
                            </ul>
                        </div>
                         <div class="nav-pillar">
                            <div class="nav-item" data-parent="aegis">
                                <div class="nav-item__content">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c-.3 0-.6.1-.8.2-.5.3-.8.8-.9 1.3l-2.5 9.1c-.2.5-.1 1.1.1 1.6.3.5.7.9 1.2 1.1l.2.1h0c.2.1.4.1.6.1h6.2c.2 0 .4 0 .6-.1h0l.2-.1c.5-.2.9-.6 1.2-1.1.3-.5.3-1.1.1-1.6l-2.5-9.1c-.1-.5-.4-1-.9-1.3C12.6 2.1 12.3 2 12 2Z"/><path d="M6 16.5c-2-1.5-3-4-2-7"/><path d="M18 16.5c2-1.5 3-4 2-7"/><path d="M12 22v-3"/><path d="M8 22h8"/></svg>
                                    <span class="nav-item__text">Protect</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                             <ul class="sub-nav-list">
                                <li><a class="sub-nav-item" data-view="aegis-3r-view">3R Watch</a></li>
                                <li><a class="sub-nav-item" data-view="aegis-reputation-view">Reputation Monitor</a></li>
                                <li><a class="sub-nav-item" data-view="aegis-scenario-view">Scenario Planner</a></li>
                            </ul>
                        </div>
                        <details class="nav-more" id="nav-more">
                        <summary class="nav-group nav-more__summary">More tools</summary>
                        <div class="nav-group" role="presentation">Act &amp; measure</div>
                        <div class="nav-pillar">
                            <div class="nav-item" data-parent="amplify">
                                <div class="nav-item__content">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
                                    <span class="nav-item__text">Engage</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                             <ul class="sub-nav-list">
                                <li><a class="sub-nav-item" data-view="amplify-campaign-view">Campaign Builder</a></li>
                                <li><a class="sub-nav-item" data-view="amplify-composer-view">Composer</a></li>
                                <li><a class="sub-nav-item" data-view="marketing-calendar-view">Content Calendar</a></li>
                                <li><a class="sub-nav-item" data-view="marketing-performance-view">Campaign Performance</a></li>
                                <li><a class="sub-nav-item" data-view="marketing-competitors-view">Competitors</a></li>
                                <li><a class="sub-nav-item" data-view="marketing-ideas-view">Audience &amp; Ideas</a></li>
                                <li><a class="sub-nav-item" data-view="engage-newsroom-view">Newsroom</a></li>
                                <li><a class="sub-nav-item" data-view="outreach-pitches-view">Pitch Board</a></li>
                                <li><a class="sub-nav-item" data-view="outreach-contacts-view">Media List</a></li>
                            </ul>
                        </div>
                        <div class="nav-pillar">
                            <div class="nav-item" data-parent="measure">
                                <div class="nav-item__content">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" x2="18" y1="20" y2="10"/><line x1="12" x2="12" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="14"/></svg>
                                    <span class="nav-item__text">Measure</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                             <ul class="sub-nav-list">
                                <li><a class="sub-nav-item" data-view="measure-objectives-view">Objectives &amp; Report</a></li>
                                <li><a class="sub-nav-item" data-view="measure-indicators-view">Outcomes &amp; Impact</a></li>
                                <li><a class="sub-nav-item" data-view="measure-methodology-view">Methodology &amp; Ethics</a></li>
                            </ul>
                        </div>
                        </details>
                        <div class="nav-group" role="presentation">Team</div>
                        <div class="nav-pillar">
                            <div class="nav-item" data-parent="workspace">
                                <div class="nav-item__content">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                                    <span class="nav-item__text">Workspace</span>
                                </div>
                                <svg class="nav-item__arrow" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                            </div>
                            <ul class="sub-nav-list">
                                <li><a class="sub-nav-item" data-view="marketing-view">Marketing</a></li>
                                <li><a class="sub-nav-item" data-view="workspace-workflow-view">Campaigns &amp; Tasks</a></li>
                                <li><a class="sub-nav-item" data-view="team-members-view">Members &amp; Invites</a></li>
                                <li><a class="sub-nav-item" data-view="workspace-feeds-view">News Sources</a></li>
                            </ul>
                        </div>
                    </nav>
                    <div id="nav-account" class="sidebar__account"></div>
                </aside>
                <div class="main-wrapper">
                    <header class="header">
                        <button type="button" id="nav-toggle" class="btn btn-ghost btn-sm btn-square nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="sidebar"><svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg></button>
                        <h1 id="view-title">Dashboard</h1>
                        <div class="header__actions">
                            <button type="button" class="btn btn-outline palette-button" data-open-palette aria-label="Search and jump"><span>Search</span><kbd>Ctrl K</kbd></button>
                            <div id="user-menu-container" class="user-menu"></div>
                            <div id="client-switcher-container">
                                <!-- Client switcher is rendered here -->
                            </div>
                            <button id="theme-toggle-button" class="btn btn-ghost btn-sm btn-square" aria-label="Toggle theme">
                                <svg id="theme-icon-sun" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
                                <svg id="theme-icon-moon" class="hidden" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
                            </button>
                        </div>
                    </header>
                    <main class="main-content" id="main-content" tabindex="-1" aria-label="Main content">
                        <div id="module-tabs" class="module-tabs" role="tablist" hidden></div>
                        <!-- Views are rendered here -->
                        <div id="dashboard-overview-view" class="view"></div>
                        <div id="nusapulse-map-view" class="view view-hidden"></div>
                        <div id="nusapulse-insights-view" class="view view-hidden"></div>
                        <div id="aegis-3r-view" class="view view-hidden"></div>
                        <div id="aegis-reputation-view" class="view view-hidden"></div>
                        <div id="duediligence-vetting-view" class="view view-hidden"></div>
                        <div id="veritas-integrity-view" class="view view-hidden"></div>
                        <div id="veritas-claim-view" class="view view-hidden"></div>
                        <div id="veritas-cases-view" class="view view-hidden"></div>
                        <div id="signal-feed-view" class="view view-hidden"></div>
                        <div id="signal-clippings-view" class="view view-hidden"></div>
                        <div id="attention-view" class="view view-hidden"></div>
                        <div id="signal-audio-view" class="view view-hidden"></div>
                        <div id="signal-video-view" class="view view-hidden"></div>
                        <div id="signal-image-analysis-view" class="view view-hidden"></div>
                        <div id="amplify-comms-view" class="view view-hidden"></div>
                        <div id="clients-view" class="view view-hidden"></div>
                         <!-- NEW VIEWS -->
                        <div id="veritas-deepfake-view" class="view view-hidden"></div>
                        <div id="aegis-scenario-view" class="view view-hidden"></div>
                        <div id="amplify-campaign-view" class="view view-hidden"></div>
                        <div id="engage-prep-view" class="view view-hidden"></div>
                        <div id="engage-newsroom-view" class="view view-hidden"></div>
                        <div id="amplify-composer-view" class="view view-hidden"></div>
                        <div id="marketing-calendar-view" class="view view-hidden"></div>
                        <div id="marketing-performance-view" class="view view-hidden"></div>
                        <div id="marketing-competitors-view" class="view view-hidden"></div>
                        <div id="marketing-ideas-view" class="view view-hidden"></div>
                        <div id="client-coverage-view" class="view view-hidden"></div>
                        <div id="client-portfolio-view" class="view view-hidden"></div>
                        <div id="team-members-view" class="view view-hidden"></div>
                        <div id="workspace-workflow-view" class="view view-hidden"></div>
                        <div id="marketing-view" class="view view-hidden"></div>
                        <div id="dashboard-assistant-view" class="view view-hidden"></div>
                        <div id="workspace-feeds-view" class="view view-hidden"></div>
                        <div id="outreach-contacts-view" class="view view-hidden"></div>
                        <div id="outreach-pitches-view" class="view view-hidden"></div>
                        <div id="measure-objectives-view" class="view view-hidden"></div>
                        <div id="measure-indicators-view" class="view view-hidden"></div>
                        <div id="measure-methodology-view" class="view view-hidden"></div>
                    </main>
                    <footer class="app-footer"><span><strong>Powered by PRVAiL</strong></span><span class="app-footer__sep" aria-hidden="true">|</span><button type="button" class="link-button" id="open-shortcuts">Shortcuts (?)</button><span class="app-footer__sep" aria-hidden="true">|</span><span><strong>Disclaimer:</strong> AI-generated insights are estimates for strategic guidance. Check the source before you act or publish.</span></footer>
                </div>
            `;
        }

        async function initializeApp() {
            if (appState.isInitialized) return;
            const appRoot = document.getElementById('app-container'); if (appRoot) initAppA11y(appRoot);
            initModules(document);
            const tabsHost = document.getElementById('module-tabs'); if (tabsHost) createRoot(tabsHost).render(<ModuleTabs initialView={getActiveView()} />);
            document.addEventListener('prvail:retry', () => switchView(getActiveView()));
            const stored = localStorage.getItem('theme');
            // Light is the default, as in the approved design; dark only when the person chose it.
            const theme = stored === 'dark' ? 'dark' : 'light';
            document.body.className = theme;
            document.documentElement.setAttribute('data-theme', theme);
            const sunIcon = document.getElementById('theme-icon-sun');
            const moonIcon = document.getElementById('theme-icon-moon');
            if(sunIcon && moonIcon) {
                sunIcon.classList.toggle('hidden', theme === 'dark');
                moonIcon.classList.toggle('hidden', theme === 'light');
            }

            try {
                await fetchClients();
                updateClientSwitcher();
                // Today is the first screen after sign-in or registration, unless the person already navigated while the libraries
                // were loading: setupEventListeners() runs before this, so a click in that window must survive, not be redrawn over.
                // getActiveView() falls back to attention-view when nothing is active, which is the usual case.
                switchView(getActiveView());
                // The phone's bar is built here, once the app shell and the first view are in the page. The call in setupEventListeners()
                // runs before the shell exists, so it cannot build it. initBottomTabs() does nothing when the bar is already there.
                initBottomTabs((view) => switchView(view));
                // The header extras (service state, new coverage, 3R, download) are added here too: the call at page start runs before the
                // signed-in shell exists, so on its own it never reaches the header. initTopbar() does nothing when they are already there.
                initTopbar();
        initMediaFallbacks();
                appState.isInitialized = true;
                // A brand-new workspace opens the guided setup once; it can be reopened from the Get started card.
                const wizardSeen = (() => { try { return localStorage.getItem('prvail.wizard.done') === '1'; } catch { return true; } })();
                if (!appState.clients.length && !wizardSeen && (authState.role === 'owner' || authState.role === 'admin')) setTimeout(openSetupWizard, 600);
            } catch (error) {
                console.error("Initialization failed:", error);
                 const mainContent = document.getElementById('main-content');
                if (mainContent) {
                    mainContent.innerHTML = `<div class="empty-state">
                        <h3>Initialization Failed</h3>
                        <p class="error-message">Could not connect to the backend services. Please check your connection and try again.</p>
                    </div>`;
                }
            }
        }

        let clientModalsWired = false; // the client modals are static HTML: wire them once, not on every setup

        function setupEventListeners() {
            initMobileNav(); // the menu drawer on a phone (wired once, however many times the shell is set up)
            // The trial notice stays on the product, but it can be closed for this visit.
            const trialBanner = document.querySelector<HTMLElement>('.trial-banner');
            if (trialBanner && !trialBanner.querySelector('.trial-banner__close')) {
                let closed = false; try { closed = sessionStorage.getItem('trialBannerClosed') === '1'; } catch { /* shown */ }
                if (closed) trialBanner.remove();
                else {
                    const x = document.createElement('button');
                    x.type = 'button'; x.className = 'trial-banner__close'; x.setAttribute('aria-label', 'Hide this notice for this visit'); x.textContent = '\u00d7';
                    x.addEventListener('click', () => { try { sessionStorage.setItem('trialBannerClosed', '1'); } catch { /* ok */ } trialBanner.remove(); });
                    trialBanner.appendChild(x);
                }
            }
            // Sidebar Navigation
            document.querySelectorAll('.nav-item').forEach(item => {
                item.addEventListener('click', () => {
                    const subList = item.nextElementSibling as HTMLElement | null;

                    const isOpen = item.classList.contains('open');

                    // Close all others
                    document.querySelectorAll('.nav-item.open').forEach(openItem => {
                        if (openItem !== item) {
                            openItem.classList.remove('open', 'active-parent');
                            const otherSubList = openItem.nextElementSibling as HTMLElement | null;
                            if (otherSubList) otherSubList.classList.remove('open');
                        }
                    });

                    // Toggle current
                    if (!isOpen) {
                        item.classList.add('open', 'active-parent');
                        if (subList) subList.classList.add('open');
                    } else {
                        item.classList.remove('open');
                        if (subList) subList.classList.remove('open');
                    }
                });
            });

            document.querySelectorAll('.sub-nav-item').forEach(link => {
                link.addEventListener('click', (e) => {
                    e.preventDefault();
                    const viewId = (e.currentTarget as HTMLElement).dataset.view;
                    if (viewId) {
                        switchView(viewId);
                    }
                });
            });
            
            // Launch Button
            document.querySelectorAll('[data-launch]').forEach(btn => btn.addEventListener('click', async () => {
                const libs = loadAppLibs(); // maps, charts and PDF export start downloading now, while the person signs in
                await ensureSignedIn();
                landingPage?.classList.add('hidden');
                appContainer?.classList.remove('hidden');
                renderAppStructure();
                renderUserMenu();
                setupEventListeners(); // Re-attach listeners to the newly rendered DOM
                await libs;
                initializeApp();
            }));
            // A link from an email or invitation (trial, invite, reset password, verify, sign-in link) goes straight to its screen, once, without a click on Sign in.
            if (!emailLinkOpened && /[?&](trial|invite|reset|verify|magic)=/.test(location.search)) {
                emailLinkOpened = true;
                setTimeout(() => document.querySelector<HTMLElement>('[data-launch]')?.click(), 0);
            }
            // A returning visitor with a valid session goes straight into the app, not back to the marketing page. The check is
            // quiet: an unauthenticated visitor keeps the landing page, and an email link above has already claimed the entry.
            // The hidden test also covers a Sign in pressed while this request was in flight, so the app is never entered twice.
            if (!emailLinkOpened && !/[?&](trial|invite|reset|verify|magic)=/.test(location.search)) {
                void (async () => {
                    try {
                        const me = await (await apiFetch('/api/auth/me')).json();
                        if (me.authenticated && !emailLinkOpened && appContainer?.classList.contains('hidden')) {
                            emailLinkOpened = true;
                            document.querySelector<HTMLElement>('[data-launch]')?.click();
                        }
                    } catch { /* offline or refused: the landing page stays, and Sign in still works */ }
                })();
            }

            // Theme Toggle
            const themeToggleButton = document.getElementById('theme-toggle-button');
            if (themeToggleButton) {
                themeToggleButton.addEventListener('click', () => {
                    const isDark = !document.body.classList.contains('dark');
                    document.body.classList.remove('light', 'dark'); document.body.classList.add(isDark ? 'dark' : 'light'); // exactly one theme class
                    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
                    localStorage.setItem('theme', isDark ? 'dark' : 'light');
                    document.getElementById('theme-icon-sun')?.classList.toggle('hidden', isDark);
                    document.getElementById('theme-icon-moon')?.classList.toggle('hidden', !isDark);
                    
                    // Re-render the current view to update charts with the new theme
                    switchView(getActiveView());
                });
            }

            
            // --- Info Modal Listeners ---
            const infoModalOverlay = document.getElementById('info-modal-overlay');
            const infoModalClose = document.getElementById('info-modal-close');

            let untrapInfo: (() => void) | null = null;
            const hideInfoModal = () => {
                infoModalOverlay?.classList.remove('visible');
                infoModalOverlay?.removeEventListener('dialog-escape', hideInfoModal);
                untrapInfo?.(); untrapInfo = null;
            };
            
            infoModalClose?.addEventListener('click', hideInfoModal);
            infoModalOverlay?.addEventListener('click', (e) => {
                if (e.target === infoModalOverlay) hideInfoModal();
            });
            infoModalOverlay?.addEventListener('dialog-escape', hideInfoModal);
            // Trap focus whenever the info dialog becomes visible (opened from other modules).
            if (infoModalOverlay) new MutationObserver(() => { const vis = infoModalOverlay.classList.contains('visible'); if (vis && !untrapInfo) untrapInfo = trapDialogFocus(infoModalOverlay); else if (!vis && untrapInfo) { untrapInfo(); untrapInfo = null; } }).observe(infoModalOverlay, { attributes: true, attributeFilter: ['class'] });

            document.getElementById('terms-link')?.addEventListener('click', (e) => {
                e.preventDefault();
                window.open('/terms.html', '_blank', 'noopener');
            });
             document.getElementById('privacy-link')?.addEventListener('click', (e) => {
                e.preventDefault();
                window.open('/privacy.html', '_blank', 'noopener');
            });
             document.getElementById('disclaimer-link')?.addEventListener('click', (e) => {
                e.preventDefault();
                window.open('/responsible-ai.html', '_blank', 'noopener');
            });
            
            // --- Add Client Modal ---
            if (!clientModalsWired) {
            clientModalsWired = true;
            const addClientModal = document.getElementById('add-client-modal-overlay');
            const resetAddLogoUploader = setupLogoUploader('add-client');
            const addIndustry = document.getElementById('client-industry-input') as HTMLSelectElement;
            const addSiteDetect = wireSiteDetect({ website: 'add-client-website-input', status: 'add-client-detect-status', industry: 'client-industry-input', name: 'client-name-input',
                namesBox: 'add-client-names', namesList: 'add-client-names-list', namesCheck: 'add-client-names-check' });
            const resetAddForm = () => {
                (document.getElementById('client-name-input') as HTMLInputElement).value = '';
                (document.getElementById('add-client-website-input') as HTMLInputElement).value = '';
                addIndustry.innerHTML = sectorOptionsHtml('');
                const st = document.getElementById('add-client-state-input'); if (st) st.innerHTML = stateOptionsHtml(null, 'All of Malaysia');
                const comp = document.getElementById('add-client-competitors-input') as HTMLInputElement | null; if (comp) comp.value = '';
                addSiteDetect.reset({ message: 'We read the website to suggest the industry.' });
                resetAddLogoUploader();
            };
            resetAddForm();
            editSiteDetect = wireSiteDetect({ website: 'edit-client-website-input', status: 'edit-client-detect-status', industry: 'edit-client-industry-input', name: undefined });
                        const closeAddClientModal = () => {
                if (closeAddDialog) { closeAddDialog(); closeAddDialog = null; } else addClientModal?.classList.remove('visible');
                resetAddForm();
            };
            document.getElementById('add-client-cancel-button')?.addEventListener('click', closeAddClientModal);
            document.getElementById('add-client-modal-close')?.addEventListener('click', closeAddClientModal);
            document.getElementById('add-client-save-button')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget as HTMLButtonElement;
                const name = (document.getElementById('client-name-input') as HTMLInputElement).value.trim();
                const website = (document.getElementById('add-client-website-input') as HTMLInputElement).value.trim();
                const industry = addIndustry.value.trim();
                if (!website) { fieldError('add-client-website-input', 'add-client-form-err', "Enter the client's website address. Add the full address, for example www.example.com."); return; }
                if (!name) { fieldError('client-name-input', 'add-client-form-err', 'Enter the client name. Type the name, then save again.'); return; }
                if (!industry) { fieldError('client-industry-input', 'add-client-form-err', "Choose the client's industry. Pick one from the list, then save again."); return; }
                btn.disabled = true;
                await addSiteDetect.whenDone().catch(() => undefined); // the site may still be being read
                btn.disabled = false;
                const found = addSiteDetect.suggestedNames();
                const include = [...new Set([name, ...found])];
                const competitors = ((document.getElementById('add-client-competitors-input') as HTMLInputElement | null)?.value || '').split(/[,;\n]/).map((t) => t.trim()).filter((t) => t.length >= 2).slice(0, 5).map((n) => ({ name: n, terms: [n] }));
                const homeState = (document.getElementById('add-client-state-input') as HTMLSelectElement | null)?.value || null;
                const watchlist = found.length || competitors.length ? { include, exclude: [], competitors } : undefined;
                btn.disabled = true;
                const ok = await handleAddClient(name, industry, appState.modalLogoDataUrl || initialsLogo(name), website, watchlist, homeState);
                btn.disabled = false;
                if (ok) closeAddClientModal(); // the form stays open if the server refused, so nothing typed is lost
            });

             // --- Edit Client Modal ---
            setupLogoUploader('edit-client');
            }

            // Global listeners
            window.addEventListener('resize', () => {
                updatePropagationLines();
            });
        }
        
        // Initial setup for the landing page
        initLanding();
        initNewsTicker(document.getElementById('landing-page') || document);
        initOutletMarks();
        initModulesSelector(document.getElementById('landing-page') || document);
        const ctaBand = document.querySelector<HTMLElement>('.cta-band'); if (ctaBand) initCtaParticles(ctaBand);
        setupEventListeners();
        initInstall((m) => showToast(m));
        initAccess(document.getElementById('landing-page') || document);
        initTableSort(); // click-to-sort on every analysis table
        // Particle background disabled for enterprise aesthetic
        initVoice(async (clip, language) => { // voice typing: PRVAiL's own transcription; the recording is not kept
            const out = await readApiJson(await apiFetch('/api/speech?language=' + encodeURIComponent(language), { method: 'POST', headers: { 'Content-Type': clip.type.split(';')[0] || 'audio/webm' }, body: clip }));
            if (out.error) throw new Error(out.error);
            return String(out.text || '');
        }, (m, isError) => showToast(m, isError ? 'error' : 'success'));
        // Ctrl+K: modules, clients and actions, read from what the menu already offers so it never drifts from it.
        initBottomTabs((view) => switchView(view));
        initWorkspaceUi();
        initTopbar();
        initMediaFallbacks();
        initCommandPalette(() => {
            const out: Command[] = [];
            document.querySelectorAll<HTMLElement>('.sub-nav-item[data-view]').forEach((a) => {
                const group = a.closest('li.nav-item, .nav-group, ul')?.parentElement?.querySelector('.nav-item__text')?.textContent?.trim() || 'Go to';
                out.push({ id: a.dataset.view || '', label: (a.textContent || '').trim(), group: 'Go to', hint: group, run: () => a.click() });
            });
            document.querySelectorAll<HTMLElement>('.client-switcher__item[data-client-id]').forEach((li) => {
                const name = (li.querySelector('.client-switcher__name')?.textContent || li.textContent || '').trim();
                if (name && !li.classList.contains('active')) out.push({ id: li.dataset.clientId || '', label: 'Switch to ' + name, group: 'Clients', run: () => li.click() });
            });
            const weekly = document.getElementById('cc-weekly'); if (weekly) out.push({ id: 'weekly-report', label: 'Weekly report', group: 'Actions', run: () => weekly.click() });
            const pdfBtn = document.querySelector<HTMLElement>('.pdf-auto, #cc-export-pdf'); if (pdfBtn) out.push({ id: 'export-pdf', label: 'Export PDF', group: 'Actions', run: () => pdfBtn.click() });
            const theme = document.getElementById('theme-toggle-button');
            if (theme) out.push({ id: 'theme', label: 'Toggle light or dark theme', group: 'Actions', run: () => theme.click() });
            return out;
        }, () => !!authState.user);
        initShortcuts();

    } catch (error) {
        if (error instanceof Error) {
            renderErrorBoundary(error);
        } else {
            renderErrorBoundary(new Error('An unknown error occurred.'));
        }
    }
});
