import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
test('Narrative Integrity asks for claims, manipulation signals, five checks, response options, steps and limits', () => {
    for (const key of ['riskScore', 'scoreJustification', 'overallAssessment', 'recommendedAction', 'keyClaims', 'manipulationSignals', 'complianceChecks', 'propagation', 'responseOptions', 'verificationSteps', 'confidence', 'limitations'])
        assert.match(app, new RegExp(`"${key}"`), key);
    for (const c of ['Defamation and fitnah risk', 'Privacy and personal data']) assert.ok(app.includes(c), c);
    assert.match(app, /Do not invent facts, sources or numbers/);
});
test('the result screen draws the new sections and does not break when the model leaves them out', () => {
    assert.match(app, /Claims in the content/);
    assert.match(app, /Response options/);
    assert.match(app, /Array\.isArray\(data\.complianceChecks\) \? data\.complianceChecks : \[\]/);
});
