import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html');
const css = read('../index.css');
const section = html.slice(html.indexOf('<section class="built-on"'), html.indexOf('</section>', html.indexOf('<section class="built-on"')) + 10);
const tracks = [...section.matchAll(/<ul class="ticker__track"([^>]*)>([\s\S]*?)<\/ul>/g)];

test('ticker: the products and services asked for, each with its real logo, and nothing else', () => {
    assert.equal(tracks.length, 2, 'one track, and a copy so the loop is seamless');
    const names = [...tracks[0][2].matchAll(/<li class="ticker__item"><span class="logo logo--(\w+)" aria-hidden="true"><\/span><span>([^<]+)<\/span><\/li>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(names, [['cloudflare', 'Cloudflare'], ['claude', 'Claude Fable'], ['claude', 'Claude Opus'], ['claude', 'Claude Sonnet'], ['qwen', 'Qwen'], ['deepseek', 'DeepSeek'], ['meta', 'Meta'], ['google', 'Google'], ['github', 'GitHub']]);
    assert.equal(tracks[1][2], tracks[0][2], 'the copy is identical');
});

test('ticker: every logo is a real SVG file in the project (no hotlinking), with a style that points at it, and the credit file is there', () => {
    const keys = new Set([...section.matchAll(/logo--(\w+)"/g)].map((m) => m[1]));
    assert.deepEqual([...keys].sort(), ['claude', 'cloudflare', 'deepseek', 'github', 'google', 'meta', 'qwen']);
    for (const k of keys) {
        const file = fs.readFileSync(new URL(`../public/logos/${k}.svg`, import.meta.url), 'utf8');
        assert.ok(file.startsWith('<svg') && file.includes('<path') && file.length < 5000, `${k}.svg is a small, real SVG`);
        assert.ok(css.includes('.logo--' + k + " { --logo: url('/logos/" + k + ".svg'); }"), k + ' has its style');
    }
    assert.ok(!/https?:\/\//.test(css.slice(css.indexOf('"Built on, and built with" ticker'))), 'the ticker styles load nothing from another site');
    assert.match(read('../public/logos/README.txt'), /CC0/);
    assert.match(read('../public/logos/README.txt'), /No endorsement or partnership is implied/);
});

test('ticker: accessible and honest. One list for screen readers, the copy hidden from them, motion that stops on hover and under reduced motion, and a note that implies no endorsement', () => {
    assert.match(tracks[0][1], /^$/, 'the first list is exposed');
    assert.match(tracks[1][1], /aria-hidden="true"/, 'the copy is hidden from assistive technology');
    assert.match(section, /aria-labelledby="built-on-title"/);
    assert.match(section, /No endorsement or partnership is implied/);
    assert.match(css, /\.ticker:hover \.ticker__track, \.ticker:focus-within \.ticker__track \{ animation-play-state: paused; \}/);
    const reduce = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n    .ticker'));
    assert.match(reduce, /\.ticker__track \{ animation-duration: 80s; \}/, 'it keeps moving under reduced motion, but slower');
    assert.match(section, /<button type="button" class="ticker-toggle" data-ticker-toggle aria-pressed="false">Pause<\/button>/, 'and can always be paused');
    assert.match(css, /\.ticker\.is-paused \.ticker__track \{ animation-play-state: paused; \}/);
    for (const [k, c] of [['cloudflare', '#F38020'], ['claude', '#D97757'], ['qwen', '#615CED'], ['deepseek', '#4D6BFE'], ['meta', '#0866FF'], ['github', '#181717']]) assert.ok(css.includes(`.logo--${k} { --logo: url('/logos/${k}.svg'); background-color: ${c}; }`), k + ' in its own colour');
    assert.match(css, /\.logo--google \{[^}]*conic-gradient[^}]*#4285F4[^}]*#34A853[^}]*#FBBC05[^}]*#EA4335/);
});

test('ticker: the note is generic: it does not say which AI does what, or what any product is used for, and it implies no endorsement', () => {
    const note = (section.match(/<p class="built-on__note">([\s\S]*?)<\/p>/) || [])[1] || '';
    assert.match(note, /A selection of the products and services behind PRVAIL/);
    assert.match(note, /No endorsement or partnership is implied/);
    assert.doesNotMatch(note, /Workers AI|Llama|run on|runs on|used to build|hosted on|EmbeddingGemma|GPT|OpenAI|models?\b/i, 'no statement of which product does what');
});

test('the ticker sits on the landing page between the figures and "How it works"', () => {
    const order = ['class="stats-strip"', 'class="built-on"', 'id="how"'].map((t) => html.indexOf(t));
    assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2]);
});
