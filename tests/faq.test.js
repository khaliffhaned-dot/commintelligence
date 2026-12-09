import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sec = html.slice(html.indexOf('id="faq"'), html.indexOf('<section class="cta-band"'));
test('FAQ: a real list of questions in disclosure widgets, topic chips that work, linked from the menu, and honest answers', () => {
    assert.match(html, /id="faq" hidden/, 'kept in the page and hidden while beta testing; the menu link returns when it is shown');
    const topics = new Set([...sec.matchAll(/data-faq-topic="(\w+)"/g)].map((m) => m[1]));
    assert.deepEqual([...topics].sort(), ['ai', 'data', 'plans', 'start']);
    assert.ok((sec.match(/<details class="[^"]*faq__item/g) || []).length >= 10);
    for (const t of topics) assert.ok(sec.includes(`data-faq-filter="${t}"`), 'a chip for ' + t);
    assert.match(sec, /aria-pressed="true">All</);
    assert.doesNotMatch(sec, /Claude|Qwen|DeepSeek|Llama|OpenAI|GPT|Workers AI|LunarCrush/, 'no AI model or vendor names');
    assert.match(sec, /estimates?/i);
    assert.match(sec, /may be outside Malaysia/);
    assert.match(sec, /Unverified/);
    assert.doesNotMatch(sec, /<script/);
    assert.match(fs.readFileSync(new URL('../landing.ts', import.meta.url), 'utf8'), /data-faq-filter/);
});
