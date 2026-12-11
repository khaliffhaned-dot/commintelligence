import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../media-preview.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('video links are recognised: YouTube embeds without cookies, direct files play, other sites get a card', () => {
    const yt = M.videoFor('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(yt.kind, 'youtube');
    assert.equal(yt.embed, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    assert.equal(M.videoFor('https://youtu.be/dQw4w9WgXcQ?t=9').kind, 'youtube');
    assert.equal(M.videoFor('https://www.youtube.com/shorts/dQw4w9WgXcQ').kind, 'youtube');
    assert.equal(M.videoFor('https://example.com/clip.mp4').kind, 'mp4');
    assert.equal(M.videoFor('https://example.com/clip.webm?x=1').kind, 'mp4');
    assert.equal(M.videoFor('https://www.tiktok.com/@a/video/123').kind, 'card');
    assert.equal(M.videoFor('https://www.facebook.com/watch/?v=1').kind, 'card');
    assert.equal(M.videoFor('https://x.com/a/status/1').kind, 'card');
    assert.equal(M.videoFor('https://www.malaysiakini.com/news/1'), null, 'a normal article link stays a link');
    assert.equal(M.videoFor('javascript:alert(1)'), null);
    assert.equal(M.videoFor('not a url'), null);
});

test('nothing loads or plays until the user taps Play, and a failed picture shows the plain placeholder', () => {
    const src = read('../media-preview.ts');
    assert.match(src, /loading = 'lazy'/, 'pictures load lazily');
    assert.match(src, /youtube-nocookie\.com\/embed\//, 'YouTube uses the no-cookie host');
    assert.match(src, /referrerPolicy = 'strict-origin-when-cross-origin'/, 'embeds send a strict referrer');
    assert.ok(!/\.autoplay|autoplay\s*[:=]/.test(src), 'never autoplay');
    assert.match(src, /addEventListener\('click'/, 'the player is built only on a tap');
    assert.match(src, /Preview not available/, 'the placeholder text');
    assert.match(src, /media-preview--thumb/, 'the small feed placeholder keeps its size');
    const clip = read('../clippings-view.ts'), cases = read('../cases-view.ts');
    assert.match(clip, /mediaPreview\(c\.url/, 'clippings render the preview in place of the bare link');
    assert.match(cases, /mediaPreview\(c\.sourceUrl/, 'cases render the preview in place of the bare link');
    assert.match(cases, /mediaPreview\(e\.url/, 'case evidence with a video link renders a preview');
    assert.ok(!/innerHTML/.test(clip), 'clippings stay built with DOM calls only');
});

test('the security rule allows only the video hosts these previews need', () => {
    const headers = read('../public/_headers');
    const csp = (headers.match(/Content-Security-Policy: ([^\r\n]*)/) || [])[1] || '';
    assert.match(csp, /frame-src [^;]*https:\/\/www\.youtube-nocookie\.com/, 'YouTube no-cookie frames');
    assert.match(csp, /media-src [^;]*https:\/\//, 'direct video files may play');
    assert.match(csp, /img-src 'self' data: blob: https:/, 'pictures from any https host still allowed');
    assert.ok(!/frame-src[^;]*facebook\.com/.test(csp), 'Facebook is not embedded');
    assert.ok(!/frame-src[^;]*tiktok\.com/.test(csp), 'TikTok is not embedded');
    assert.ok(!/frame-src[^;]*\shttps:(\s|;|$)/.test(csp), 'frames are not opened to every host');
});
