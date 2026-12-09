import test from 'node:test';
import assert from 'node:assert/strict';
import { matchSql, parseQuery, variants } from '../functions/_lib/query.js';

test('the plain syntax: words are all required, OR gives alternatives, quotes keep a phrase together and a minus excludes', () => {
    assert.deepEqual(parseQuery('maybank loan'), { groups: [['maybank', 'loan']], exclude: [] });
    assert.deepEqual(parseQuery('petronas OR 国油'), { groups: [['petronas'], ['国油']], exclude: [] });
    assert.deepEqual(parseQuery('"harga minyak" -boikot'), { groups: [['harga minyak']], exclude: ['boikot'] });
    assert.deepEqual(parseQuery('a OR OR'), { groups: [], exclude: [] }, 'a one-letter word is not a term');
    assert.deepEqual(parseQuery('国'), { groups: [['国']], exclude: [] }, 'one Chinese character is a word');
    assert.deepEqual(parseQuery(''), { groups: [], exclude: [] });
});

test('Traditional and Simplified forms of common characters are looked for together', () => {
    assert.deepEqual(variants('國油').sort(), ['国油', '國油'].sort());
    assert.deepEqual(variants('petronas'), ['petronas']);
});

test('the SQL is a series of INSTR tests, grouped as written, with the same values bound in order', () => {
    const p = parseQuery('maybank OR "bank negara" -boikot');
    const { clause, args } = matchSql('title', p);
    assert.ok(clause.includes(' AND NOT (INSTR(LOWER(title), ?) > 0)'), 'the excluded word is a NOT test');
    assert.equal((clause.match(/INSTR/g) || []).length, 3);
    assert.deepEqual(args, ['maybank', 'bank negara', 'boikot']);
    assert.deepEqual(matchSql('title', { groups: [], exclude: [] }), { clause: '0', args: [] });
});

test('the query really matches rows: either word, the phrase, not the excluded word, and both Chinese forms', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE items (title TEXT)');
    for (const t of ['Maybank raises rates', 'Bank Negara holds rate', 'Maybank boikot call', '國油 profit up', '国油 shares']) db.prepare('INSERT INTO items VALUES (?)').run(t);
    const find = (q) => { const m = matchSql('title', parseQuery(q)); return db.prepare('SELECT title FROM items WHERE ' + m.clause).all(...m.args).map((r) => r.title).sort(); };
    assert.deepEqual(find('maybank OR "bank negara"'), ['Bank Negara holds rate', 'Maybank boikot call', 'Maybank raises rates']);
    assert.deepEqual(find('maybank -boikot'), ['Maybank raises rates']);
    assert.deepEqual(find('国油'), ['国油 shares', '國油 profit up'].sort());
});
