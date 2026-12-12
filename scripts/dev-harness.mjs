// A local stand-in for the Cloudflare backend, for looking at the signed-in screens. NOT part of the product or its build (it lives in scripts/).
//   node scripts/dev-harness.mjs            serves /api on http://127.0.0.1:8788 with an in-memory database, seeded with one organisation,
//                                           one client and some stored headlines, and a fake AI that answers with canned JSON.
//   Open  http://127.0.0.1:8788/__login     to get the session cookie, then run Vite with a proxy of /api to this port.
// It uses the same in-memory D1 stand-in and the same middleware and route handlers as the tests, so a screen sees real API shapes.
import http from 'node:http';
import { makeEnv, signUp, api, load, site } from '../tests/helpers.js';

const PORT = Number(process.env.HARNESS_PORT || 8788);
const env = makeEnv({ extra: { ADMIN_PASSCODE: 'harness-passcode-1', MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY || 'harness-dev-key-for-local-checks-only-0123456789' } });

// ---- a fake AI: vision gets a reviewer-style JSON answer, text gets a plain JSON object ----
let aiCalls = 0;
env.AI = {
    run: async (model, input) => {
        aiCalls++;
        // Ask PRVAiL: first a tool call, then an answer that cites the first result
        if (Array.isArray(input.messages) && input.messages[0] && /You are PRVAiL, an assistant/.test(input.messages[0].content || '')) {
            const tool = input.messages.find((m) => m.role === 'tool');
            if (!tool && input.tools) return { choices: [{ message: { content: '', tool_calls: [{ id: 'h1', type: 'function', function: { name: 'search_coverage', arguments: JSON.stringify({ query: 'bank', days: 30 }) } }] } }] };
            return { choices: [{ message: { content: tool && /"n":1/.test(tool.content) ? 'From your stored coverage this month:\n- **A bank launched a savings product** for first-time earners [1].\n\nSentiment is an AI estimate, so check the article before you quote it.' : 'I found no stored coverage for that. Try a longer period, or check Client Coverage.' } }] };
        }
        const asText = JSON.stringify(input);
        if (/AI-generated or manipulated/.test(asText)) {
            const lean = aiCalls % 3;
            const verdict = lean === 0 ? 'Likely authentic' : lean === 1 ? 'Inconclusive' : 'Likely AI-generated';
            const findings = verdict === 'Likely AI-generated' ? [{ category: 'text', observation: 'Lettering on the lower ticker looks smeared', region: 'bottom strip', strength: 'weak' }] : [];
            return { response: JSON.stringify({ verdict, confidence: 55, findings, top_evidence: findings.map((f) => f.observation) }) };
        }
        if (/bge|embedding/i.test(model)) return { data: [Array(1024).fill(0.1)] };
        if (/riskScore/.test(asText)) return { response: JSON.stringify({ riskScore: 62, scoreJustification: 'Forwarded-message style with a health claim and no source.', overallAssessment: 'The message presents an unverified claim as urgent and asks people to forward it. That pattern spreads fitnah quickly.', recommendedAction: 'Prepare holding statement', complianceChecks: [{ checkName: 'Racial Sensitivity', severity: 'Low', details: 'No racial references.' }, { checkName: 'Religious Sensitivity', severity: 'Medium', details: 'Mentions a religious festival in a misleading way.' }, { checkName: 'Political Neutrality', severity: 'None', details: 'No political content.' }], propagation: { viralityScore: 55, reachEstimate: 120000, keyAmplifier: 'Family chat groups', timescale: '6-12 hours' } }) };
        if (/claim/i.test(asText) && /verdict/i.test(asText)) return { response: JSON.stringify({ verdict: 'Mixed', confidence: 'Medium', reasoning: 'Stored headlines point both ways: one outlet reports a launch, another reports queues on day one.', supporting: [0], contradicting: [1], risk: 'Medium', riskReason: 'Could mislead customers about service.' }) };
        return { response: JSON.stringify({ summary: 'Sample summary from the harness.', action: 'Check the source before acting.', result: {} }) };
    },
};

const user = await signUp(env, { email: 'demo@example.com', orgName: 'Admin Workspace' });
env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(user.org.id);
if (!process.env.HARNESS_EMPTY) {
    await api(env, 'clients', 'POST', { cookie: user.cookie, body: site('www.maybank.com') }); // HARNESS_EMPTY=1 starts with no client, to see the guided setup
    env.sql.prepare("UPDATE clients SET name = 'Maybank' WHERE org_id = ?").run(user.org.id); // the short brand name a real client would have, so headlines that name it are found
}
const now = Math.floor(Date.now() / 1000);
const rows = [
    ['State investment agency reports record approvals', 'The Star', 'Positive', 'Economy'], ['Ministry publishes new fuel subsidy guidelines', 'Bernama', 'Neutral', 'Energy'],
    ['Residents raise concerns over delayed highway repairs', 'Malaysiakini', 'Negative', 'Infrastructure'], ['A bank launches a savings product for first-time earners', 'The Edge', 'Positive', 'Banking & Finance'],
    ['Plantation group reports quarterly results', 'NST', 'Neutral', 'Plantation'], ['Flood relief questioned in the east coast', 'Free Malaysia Today', 'Negative', 'Public Services'],
];
rows.forEach(([title, source, sentiment, sector], i) => env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment,sector,audience) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('h' + i, title, 'https://example.com/' + i, source, now - i * 3600, now, 'harness', 1, sentiment, sector, 'General public'));
// a few real articles with published bylines, so "Find journalists from coverage" can be tried against live pages (HARNESS_OFFLINE=1 leaves them out)
if (!process.env.HARNESS_OFFLINE) [
    ['Govt exploring AI wealth fund', 'https://www.lowyat.net/2026/410437/govt-exploring-ai-wealth-fund/', 'Lowyat.NET', 'Technology'],
    ['What to expect on Bursa Malaysia this Thursday', 'https://focusmalaysia.my/what-to-expect-on-bursa-malaysia-this-thursday-248/', 'Focus Malaysia', 'Banking & Finance'],
    ['Selagi ada pembeli, selagi itu ada pencuri kabel', 'https://www.kosmo.com.my/2026/11/26/selagi-ada-pembeli-selagi-itu-ada-pencuri-kabel/', 'Kosmo!', 'Public Services'],
    ['Flood: Vietnam trade deal (wire story)', 'https://www.freemalaysiatoday.com/category/business/2026/11/26/vietnam-says-working-with-us-to-finalise-trade-deal-as-soon-as-possible', 'Free Malaysia Today', 'Banking & Finance'],
].forEach(([title, url, source, sector], i) => env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment,sector,audience) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('live' + i, title, url, source, now - 1800 * (i + 1), now, 'harness', 1, 'Neutral', sector, 'General public'));

// One flagged headline and one 3R item naming the client, so the advisory badge, the Today cards and the Risk summary list have something to show.
// Dev fixture only: the product's own tagging decides this in production.
env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment,sector,audience,risk,risk_conf) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('risk0', 'Scam SMS tells Maybank customers to claim a refund and give their account details', 'https://example.com/risk-0', 'The Star', now - 1200, now, 'harness', 1, 'Negative', 'Banking & Finance', 'Consumers & Public', 'scam', 72);
env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment,sector,audience,risk,risk_conf) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('r30', 'Maybank security guard alleges racial slur row; police report lodged and management apologises', 'https://example.com/r3-0', 'Malaysiakini', now - 5400, now, 'harness', 1, 'Negative', 'Banking & Finance', 'General public', 'none', 0);

// a fake vector index that returns every stored headline as a close match, and a fake report store, so Claim Check can run
env.VECTORIZE = { query: async () => ({ matches: env.sql.prepare('SELECT id FROM items').all().map((r, i) => ({ id: r.id, score: 0.9 - i * 0.05 })) }) };
env.REPORTS = {
    store: new Map(),
    put: async function (k, v, o) { this.store.set(k, { v, o, at: new Date() }); },
    get: async function (k) { const x = this.store.get(k); return x ? { body: x.v, text: async () => x.v } : null; },
    list: async function ({ prefix }) { return { truncated: false, objects: [...this.store.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, x]) => ({ key, uploaded: x.at, size: String(x.v).length, customMetadata: (x.o && x.o.customMetadata) || {} })) }; },
};

const mw = await load('functions/api/_middleware.js');
const cache = {};
const handlerFor = async (route) => (cache[route] ??= await load(`functions/api/${route}.js`).catch(() => null));

http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
        if (url.pathname === '/__login') { res.writeHead(302, { 'Set-Cookie': `${user.cookie}; Path=/; HttpOnly; SameSite=Lax`, Location: process.env.HARNESS_APP || 'http://localhost:5211/' }); return res.end(); }
        // public pages: client report links (/r/<token>) and newsrooms (/n/...)
        const pub = url.pathname.match(/^\/r\/([^/]+)$/) ? ['functions/r/[token].js', { token: url.pathname.slice(3) }]
            : url.pathname.startsWith('/n/') ? ['functions/n/[[path]].js', { path: url.pathname.slice(3).split('/') }] : null;
        if (pub) {
            const out = await (await load(pub[0])).onRequestGet({ request: new Request(url.href), env, params: pub[1] });
            res.writeHead(out.status, Object.fromEntries(out.headers)); return res.end(Buffer.from(await out.arrayBuffer()));
        }
        if (!url.pathname.startsWith('/api/')) { res.writeHead(404); return res.end('not found'); }
        const route = url.pathname.slice('/api/'.length).replace(/\/$/, '');
        const mod = await handlerFor(route);
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });
        const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (v) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
        headers.set('CF-Connecting-IP', '127.0.0.1'); headers.set('X-Requested-With', 'fetch');
        const request = new Request(url.href, { method: req.method, headers, body });
        const h = mod && mod['onRequest' + req.method[0] + req.method.slice(1).toLowerCase()];
        if (!h) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'harness: no handler for ' + route })); }
        const data = {};
        const out = await mw.onRequest({ request, env, data, next: () => h({ request, env, data }) });
        const outHeaders = {}; out.headers.forEach((v, k) => { if (k !== 'set-cookie') outHeaders[k] = v; });
        const cookies = out.headers.getSetCookie ? out.headers.getSetCookie() : [];
        if (cookies.length) outHeaders['set-cookie'] = cookies;
        res.writeHead(out.status, outHeaders); res.end(Buffer.from(await out.arrayBuffer()));
    } catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'harness: ' + (e && e.message) })); }
}).listen(PORT, '127.0.0.1', () => console.log(`harness API on http://127.0.0.1:${PORT}  (login: /__login)`));
