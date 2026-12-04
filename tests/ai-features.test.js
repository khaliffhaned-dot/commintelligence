import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { MODEL_MAP } from '../functions/_lib/ai-router.js';

const NOW = Math.floor(Date.now() / 1000);

test('each AI feature runs on its own model', () => {
    const used = [MODEL_MAP['text.summarize'], MODEL_MAP['text.explain'], MODEL_MAP['translation'], MODEL_MAP['text.embeddings'], MODEL_MAP['text.insights']];
    assert.equal(new Set(used).size, 5, used.join(', '));
});

test('translate: a Malay headline goes through the translation model; English is returned unchanged; empty and signed-out are refused', async () => {
    const seen = [];
    const env = makeEnv({ ai: { run: async (model, input) => { seen.push([model, input]); return { translated_text: 'The government will build a new school' }; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const ms = await api(env, 'translate', 'POST', { cookie: u.cookie, body: { text: 'Kerajaan akan bina sekolah baharu untuk rakyat' } });
    assert.equal(ms.status, 200); assert.equal(ms.body.from, 'ms'); assert.match(ms.body.translation, /new school/);
    assert.equal(seen[0][0], MODEL_MAP['translation']); assert.equal(seen[0][1].source_lang, 'malay'); assert.equal(seen[0][1].target_lang, 'english');
    const en = await api(env, 'translate', 'POST', { cookie: u.cookie, body: { text: 'Bank posts record profit' } });
    assert.equal(en.body.unchanged, true); assert.equal(seen.length, 1);
    assert.equal((await api(env, 'translate', 'POST', { cookie: u.cookie, body: { text: ' ' } })).status, 400);
    assert.equal((await api(env, 'translate', 'POST', { cookie: '', body: { text: 'Kerajaan akan bina sekolah' } })).status, 401);
});

test('r3-explain: explains one flagged story with the explain model, never a legal verdict; an unflagged or unknown story is refused', async () => {
    const seen = [];
    const env = makeEnv({ ai: { run: async (model, input) => { seen.push(model); return { response: 'Flagged for royalty wording. Check the story itself. This is an estimate.' }; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const ins = (id, title) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)').run(id, title, 'https://x.test/' + id, 'The Star', NOW - 600, NOW - 600);
    ins('r1', 'Police report lodged over insult to Sultan Ibrahim'); ins('r2', 'Bank posts record profit');
    const ok = await api(env, 'r3-explain', 'POST', { cookie: u.cookie, body: { id: 'r1' } });
    assert.equal(ok.status, 200); assert.match(ok.body.explanation, /estimate/); assert.equal(seen[0], MODEL_MAP['text.explain']);
    assert.equal((await api(env, 'r3-explain', 'POST', { cookie: u.cookie, body: { id: 'r2' } })).status, 400);
    assert.equal((await api(env, 'r3-explain', 'POST', { cookie: u.cookie, body: { id: 'nope' } })).status, 404);
    assert.equal((await api(env, 'r3-explain', 'POST', { cookie: '', body: { id: 'r1' } })).status, 401);
});

test('transcribe: falls back to the original Whisper when the preferred model fails, and reads its timed VTT', async () => {
    const { transcribe, parseTranscription, parseVtt } = await import('../functions/_lib/audio.js');
    const calls = [];
    const env = makeEnv({ ai: { run: async (model) => { calls.push(model); if (model.includes('turbo')) throw new Error('down'); return { text: 'Hello. World.', vtt: 'WEBVTT\n\n00:00.000 --> 00:02.000\nHello.\n\n00:02.000 --> 00:04.500\nWorld.\n' }; } } });
    const out = await transcribe(env, new Uint8Array([1, 2, 3]), 'en', 'o1');
    assert.deepEqual(calls, ['@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper']);
    const { segments, durationSec } = parseTranscription(out, 3);
    assert.equal(segments.length, 2); assert.equal(segments[1].start, 2); assert.equal(durationSec, 5);
    assert.equal(parseVtt('WEBVTT\n\n01:02:03.500 --> 01:02:05.000\nLate line').length, 1);
});

test('audio-insights: chapters and talking points kept, a quote that is not in the transcript is dropped, other organisations get 404', async () => {
    const reply = { response: JSON.stringify({ chapters: [{ t: 0, title: 'Opening' }, { t: 30, title: 'Fees' }], quotes: [{ t: 30, text: 'We will not raise fees this year' }, { t: 40, text: 'An invented sentence nobody said' }], talkingPoints: ['Fees'] }) };
    const env = makeEnv({ ai: { run: async () => reply } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const orgId = (await api(env, 'auth/me', 'GET', { cookie: u.cookie })).body.org.id;
    env.sql.prepare('INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, topics, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run('a1', orgId, 'Radio', 'audio', 'en', 60, JSON.stringify([{ start: 0, text: 'Welcome to the show.' }, { start: 30, text: 'We will not raise fees this year, the minister said.' }]), '[]', NOW);
    const r = await api(env, 'audio-insights', 'POST', { cookie: u.cookie, body: { id: 'a1' } });
    assert.equal(r.status, 200); assert.equal(r.body.chapters.length, 2); assert.equal(r.body.quotes.length, 1); assert.match(r.body.quotes[0].text, /not raise fees/);
    const other = await bizSignUp(env, { orgName: 'Beta Comms' });
    assert.equal((await api(env, 'audio-insights', 'POST', { cookie: other.cookie, body: { id: 'a1' } })).status, 404);
});

test('summaries name the organisation and the clients: Today briefing and clip insights put them in the prompt', async () => {
    const prompts = [];
    const env = makeEnv({ ai: { run: async (m, input) => { prompts.push(JSON.stringify(input)); return { response: JSON.stringify({ summary: 'ok.', action: 'Prepare a statement for Maybank.', chapters: [], quotes: [], talkingPoints: [] }) }; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const orgId = (await api(env, 'auth/me', 'GET', { cookie: u.cookie })).body.org.id;
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sector, sentiment, classified) VALUES (?,?,?,?,?,?,?,?,1)').run('s1', 'Maybank raises fees', 'https://x.test/s1', 'The Star', NOW - 600, NOW - 600, 'Banking & Finance', 'Negative');
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const r = await api(env, 'ai-summary', 'GET', { cookie: u.cookie });
    assert.equal(r.status, 200); assert.match(r.body.action, /Maybank/);
    const sent = prompts.join(' ');
    assert.match(sent, /Alpha Comms/); assert.match(sent, /names client: Maybank/);
    env.sql.prepare('INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, topics, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run('c1', orgId, 'Radio', 'audio', 'en', 60, JSON.stringify([{ start: 0, text: 'Maybank will raise fees.' }]), '[]', NOW);
    env.sql.prepare('INSERT INTO audio_mentions (id, org_id, transcript_id, entity, context, start_sec, sentiment) VALUES (?,?,?,?,?,?,?)').run('m1', orgId, 'c1', 'Maybank', 'Maybank will raise fees.', 0, 'Negative');
    const i = await api(env, 'audio-insights', 'POST', { cookie: u.cookie, body: { id: 'c1' } });
    assert.equal(i.status, 200); assert.deepEqual(i.body.clients, ['Maybank']); assert.match(i.body.action, /Maybank/);
    assert.match(prompts[prompts.length - 1], /Maybank: 1 mention/);
});

test('the briefing for a selected client puts that client\'s headlines first and writes the step for them', async () => {
    const prompts = [];
    const env = makeEnv({ ai: { run: async (m, input) => { prompts.push(JSON.stringify(input)); return { response: JSON.stringify({ summary: 'ok.', action: 'Brief the Maybank spokesperson.' }) }; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const ins = env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sector, sentiment, classified) VALUES (?,?,?,?,?,?,?,?,1)');
    ins.run('f1', 'Weather turns wet', 'https://x.test/f1', 'The Star', NOW - 60, NOW - 60, 'Other', 'Neutral');
    ins.run('f2', 'Maybank raises fees', 'https://x.test/f2', 'The Star', NOW - 600, NOW - 600, 'Banking & Finance', 'Negative');
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const r = await api(env, 'ai-summary', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id });
    assert.equal(r.status, 200);
    const sent = prompts.join(' ');
    assert.match(sent, /briefing is for the client Maybank/); assert.ok(sent.indexOf('Maybank raises fees') < sent.indexOf('Weather turns wet'));
});

test('client research: reads only public pages, stores a profile with its sources, never invents, other organisations cannot read it', async () => {
    const reply = { response: JSON.stringify({ kind: 'political party', summary: 'A Malaysian party.', people: ['Ali Bin Abu'], watch: ['Parti Contoh'], risks: [] }) };
    const env = makeEnv({ ai: { run: async () => reply } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Parti Contoh') });
    const rss = '<rss><channel><item><title>Parti Contoh holds assembly</title><link>https://news.example.com/a</link><source>The Star</source></item></channel></rss>';
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('news.google.com')) return new Response(rss, { status: 200 });
        if (u.includes('wikipedia.org/w/api')) return new Response('["x",[],[],[]]', { status: 200 });
        return new Response('<html><title>Parti Contoh</title><body><h1>Welcome</h1></body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    };
    try {
        assert.equal((await api(env, 'client-research', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id })).body.research, null);
        const r = await api(env, 'client-research', 'POST', { cookie: u.cookie, body: { clientId: c.body.id } });
        assert.equal(r.status, 200); assert.equal(r.body.research.kind, 'political party'); assert.deepEqual(r.body.research.people, ['Ali Bin Abu']);
        assert.ok(r.body.research.sources.some((s) => s.url === 'https://news.example.com/a'));
        assert.equal((await api(env, 'client-research', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id })).body.research.kind, 'political party');
        const other = await bizSignUp(env, { orgName: 'Beta Comms' });
        assert.equal((await api(env, 'client-research', 'GET', { cookie: other.cookie, qs: '?clientId=' + c.body.id })).status, 404);
        assert.equal((await api(env, 'client-research', 'POST', { cookie: other.cookie, body: { clientId: c.body.id } })).status, 404);
    } finally { globalThis.fetch = real; }
});

test('AMEC guide: a dedicated model answers from the empty stages, steps are cleaned, no AI means 503, bad client 404', async () => {
    const prompts = [];
    const reply = { response: JSON.stringify({ answer: 'Outputs are not results.', steps: [{ title: 'Set an objective', where: 'Objectives & Report', how: 'Pick a metric and a target.', example: 'Example: 60% positive' }, { title: '' }], gap: 'Outcomes are empty.' }) };
    const env = makeEnv({ ai: { run: async (m, input) => { prompts.push(m + ' ' + JSON.stringify(input)); return reply; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const r = await api(env, 'amec-guide', 'POST', { cookie: u.cookie, body: { question: 'How do I show outcomes?', stages: [{ key: 'outputs', items: 12 }, { key: 'outcomes', items: 0 }], objectives: 1 } });
    assert.equal(r.status, 200); assert.equal(r.body.steps.length, 1); assert.equal(r.body.steps[0].where, 'Objectives & Report');
    assert.match(prompts.join(' '), /deepseek/); assert.match(prompts.join(' '), /Empty stages: objectives, inputs, activities, outtakes, outcomes, impact/); assert.match(prompts.join(' '), /never recommend advertising value equivalents/);
    assert.equal((await api(env, 'amec-guide', 'POST', { cookie: u.cookie, body: { clientId: 'nope' } })).status, 404);
    assert.equal((await api(env, 'amec-guide', 'POST', { cookie: '', body: {} })).status, 401);
    const none = makeEnv({}); const n = await bizSignUp(none, { orgName: 'Beta Comms' });
    assert.equal((await api(none, 'amec-guide', 'POST', { cookie: n.cookie, body: {} })).status, 503);
});
