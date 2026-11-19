import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../functions/_lib/classify.js';

// A fake Workers AI binding that returns whatever `results` we hand it.
const fakeAI = (results) => ({ run: async () => ({ response: JSON.stringify({ results }) }) });

test('classify: a valid tag is passed through', async () => {
    const env = { AI: fakeAI([{ i: 0, sector: 'Banking & Finance', sentiment: 'Negative', audience: 'Investors & Markets', risk: 'none', risk_confidence: 0 }]) };
    const [t] = await classify(env, [{ text: 'Maybank shares fall on weak results' }]);
    assert.equal(t.sector, 'Banking & Finance');
    assert.equal(t.sentiment, 'Negative');
    assert.equal(t.audience, 'Investors & Markets');
});

test('classify: an off-list or missing sector becomes "Other", never a blank', async () => {
    const env = { AI: fakeAI([
        { i: 0, sector: 'Politics', sentiment: 'Neutral', audience: 'Government & Regulators', risk: 'none' }, // not a listed sector
        { i: 1, sentiment: 'Neutral', audience: 'Consumers & Public', risk: 'none' },                         // no sector at all
    ]) };
    const out = await classify(env, [{ text: 'Cabinet reshuffle announced' }, { text: 'Some general headline' }]);
    assert.equal(out[0].sector, 'Other');
    assert.equal(out[1].sector, 'Other');
});

test('classify: a missing result for an index still yields a usable row defaulted to Other', async () => {
    const env = { AI: fakeAI([]) }; // model returned nothing for index 0
    const [t] = await classify(env, [{ text: 'Anything' }]);
    assert.equal(t.sector, 'Other');
    assert.equal(t.sentiment, null);
    assert.equal(t.audience, null);
});
