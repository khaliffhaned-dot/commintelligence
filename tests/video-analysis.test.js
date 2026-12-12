import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tsx = read('../index.tsx');
const modulesSrc = read('../modules.ts');
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(modulesSrc, { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('Video Analysis is a labelled menu entry with its own screen and renderer', () => {
    assert.match(tsx, /data-view="signal-video-view">Video Analysis<\/a>/);
    assert.match(tsx, /<div id="signal-video-view" class="view view-hidden"><\/div>/);
    assert.match(tsx, /'signal-video-view': \(\) => renderAudioView\(\{ containerId: 'signal-video-view', videoOnly: true \}\)/);
    // The menu row sits in Monitor, between Audio Coverage and Image Analysis.
    const monitor = tsx.slice(tsx.indexOf('data-view="signal-audio-view"'), tsx.indexOf('data-view="signal-image-analysis-view"'));
    assert.ok(monitor.includes('signal-video-view'), 'video sits with audio and images');
});

test('Video Analysis reuses the clip flow, video-first: video upload, video link, transcription, mentions and frames', () => {
    const start = tsx.indexOf('async function renderAudioView(');
    const view = tsx.slice(start, tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    assert.match(view, /opts\.videoOnly \? 'Video Analysis' : 'Audio Coverage'/, 'the screen names itself');
    assert.match(view, /accept="\$\{opts\.videoOnly/, 'video-only file picker');
    assert.match(view, /A direct link to a video file, up to 8 MB/, 'the link hint says video');
    assert.match(view, /\/api\/audio\?source=\$\{encodeURIComponent\(src\)\}&language=/, 'same transcription API');
    assert.match(view, /\/api\/audio\?url=\$\{encodeURIComponent\(link\)\}/, 'same link API');
    assert.match(view, /v\.frames/, 'frame-based checks are surfaced');
    assert.match(view, /renderAudioView\(opts\)/, 'adding a clip re-renders the open screen');
    assert.match(view, /No videos yet/, 'its own empty state');
});

test('the module leads with Video Analysis, and Audio Coverage and Image Analysis stay one tab away', () => {
    const m = M.moduleOf('signal-video-view');
    assert.ok(m, 'video is in a module');
    assert.equal(m.name, 'Video Analysis');
    assert.equal(m.tabs[0].view, 'signal-video-view', 'video leads the module, so the menu row reads Video Analysis');
    assert.deepEqual(m.tabs.map((t) => t.view), ['signal-video-view', 'signal-audio-view', 'signal-image-analysis-view']);
    assert.equal(M.moduleOf('signal-audio-view').name, 'Video Analysis', 'audio opens under the same module row');
});

test('Deepfake Detection is in the menu, in the Verify module, with its own screen', () => {
    assert.match(tsx, /data-view="veritas-deepfake-view">Deepfake Detection<\/a>/);
    assert.match(tsx, /<div id="veritas-deepfake-view" class="view view-hidden"><\/div>/);
    assert.match(tsx, /'veritas-deepfake-view': renderVeritasDeepfakeView/);
    const verify = M.moduleOf('veritas-deepfake-view');
    assert.ok(verify && verify.name === 'Verify');
    assert.ok(verify.tabs.some((t) => t.view === 'veritas-deepfake-view' && t.label === 'Deepfake Detection'));
});

test('Deepfake Detection never dead-ends on a video: it says so and routes to Video Analysis', () => {
    const start = tsx.indexOf('function renderVeritasDeepfakeView()');
    const view = tsx.slice(start, tsx.indexOf('// --- Image Authenticity Check'));
    assert.match(view, /if \(file && isVideoFile\(file\)\)/, 'a dropped video is detected, not ignored');
    assert.match(view, /This check reads images only/, 'a clear message in place');
    assert.match(view, /id="deepfake-go-video"/, 'a button onward');
    assert.match(view, /\.sub-nav-item\[data-view="signal-video-view"\]/, 'the button opens Video Analysis');
    assert.match(view, /addEventListener\('drop'/, 'drops are handled, so a video drop is not silent');
    assert.match(view, /id="deepfake-to-video"/, 'the prompt names Video Analysis before any drop');
    assert.match(view, /accept="image\/\*"/, 'the picker still asks for images, so no wrong check starts');
});

test('no other screen quietly shows Video Analysis content in the audio screen only', () => {
    // Both screens exist and neither hijacks the other container.
    assert.match(tsx, /document\.getElementById\(opts\.containerId \|\| 'signal-audio-view'\)/);
    assert.match(tsx, /document\.getElementById\('signal-video-view'\)\?\.contains\(body\)/);
});
