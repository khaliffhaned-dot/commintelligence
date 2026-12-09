import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../invite-messages.ts', import.meta.url), 'utf8').replace(/: \{ \[k in Audience\]: string \}/g, '').replace(/export type[^\n]*\n/g, '').replace(/export interface[^\n]*\n/, '').replace(/: \{ id: \w+; label: string \}\[\]/g, '').replace(/\(i: InviteInput\): string/, '(i)').replace(/\(n: string\)/, '(n)').replace(/\(i: InviteInput\)/, '(i)');
const { buildInvite, CHANNELS, AUDIENCES } = await import('data:text/javascript,' + encodeURIComponent(src));

test('invitation messages: every channel and audience carries the link and the honest note, the connection note fits LinkedIn, and a reputable person is addressed with respect', () => {
    const base = { name: 'Dato Aisha Rahman', days: 14, link: 'https://peranti.app/?trial=abc', sender: 'Khaliff' };
    for (const c of CHANNELS) for (const a of AUDIENCES) {
        const m = buildInvite({ ...base, channel: c.id, audience: a.id });
        if (c.id === 'linkedin-connect') { assert.ok(m.length <= 300, c.id + ' ' + a.id + ' ' + m.length); assert.ok(!m.includes('trial=abc'), 'no link in a connection request'); continue; }
        assert.ok(m.includes(base.link), c.id + ' ' + a.id);
        assert.match(m, /14/); assert.match(m, /anggaran|estimates/);
    }
    const v = buildInvite({ ...base, channel: 'whatsapp-en', audience: 'vip' });
    assert.match(v, /Dear Dato Aisha Rahman/); assert.match(v, /With respect|walk you through/);
    assert.match(buildInvite({ ...base, channel: 'whatsapp-en', audience: 'agency' }), /^Hi Dato,/);
});
