import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('landing header: the last word is a solid, full-width bar with no glass', () => {
    const start = css.lastIndexOf('/* Landing header: a solid, full-width bar');
    assert.ok(start > 0, 'the solid header block exists');
    assert.equal(css.indexOf('Glass header'), -1, 'the frosted header block is gone');
    const after = css.slice(start);
    const rule = after.slice(0, after.indexOf('}'));
    for (const must of ['position: sticky; top: 0', 'margin: 0 !important', 'border-radius: 0 !important', 'background: #ffffff !important', 'backdrop-filter: none !important', 'box-shadow: none !important']) assert.ok(rule.includes(must), must);
    const later = after.slice(rule.length);
    assert.doesNotMatch(later, /landing-header[^{]*\{[^}]*backdrop-filter:\s*(?!none)/, 'nothing later turns the blur back on');
});

test('landing header: one row at every width; the early-access button has a short label for very small screens', () => {
    assert.match(html, /class="btn btn-primary nav-request" data-request-access aria-label="Request early access"><span class="nav-request__long">Request early access<\/span><span class="nav-request__short" aria-hidden="true">Get access<\/span><\/button>/);
    const block = css.slice(css.lastIndexOf('/* Landing header: a solid, full-width bar'));
    assert.match(block, /@media \(max-width: 720px\) \{[\s\S]*?\.landing-nav__link \{ display: none; \}/);
    assert.match(block, /@media \(max-width: 359px\) \{[\s\S]*?\.nav-request__long \{ display: none; \}[\s\S]*?\.nav-request__short \{ display: inline; \}/);
});

test('the landing page has no "How it works" or "Modules" sections, and nothing hidden or withdrawn in the app is advertised', () => {
    assert.ok(!html.includes('id="how"') && !html.includes('id="modules"'));
    assert.doesNotMatch(html, /Due diligence|deepfake|Deepfake|Image Analysis|Prep Lab|Comms Suite|Narrative Integrity/);
});
