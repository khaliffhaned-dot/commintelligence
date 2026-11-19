import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS, regionByName } from '../functions/_lib/states.js';

const match = (title) => REGIONS.filter((r) => r.re.test(title)).map((r) => r.name);

test('geocode: a bare state name still matches its state', () => {
    assert.deepEqual(match('Banjir besar melanda Kelantan'), ['Kelantan']);
    assert.deepEqual(match('Selangor announces new water tariff'), ['Selangor']);
});

test('geocode: a town or district maps to its state even when the state is not named', () => {
    assert.deepEqual(match('Kemalangan di Ipoh ragut dua nyawa'), ['Perak']);
    assert.deepEqual(match('New LRT line opens in Shah Alam'), ['Selangor']);
    assert.deepEqual(match('Banjir di Kota Bharu makin buruk'), ['Kelantan']);
    assert.deepEqual(match('Kuching hosts Sarawak cultural festival'), ['Sarawak']); // Kuching + Sarawak -> still one region
    assert.deepEqual(match('Majlis perasmian di Kota Kinabalu'), ['Sabah']);
    assert.deepEqual(match('George Town heritage zone gets funding'), ['Pulau Pinang']);
});

test('geocode: the Malay word "perak" (silver) is not the state, but the city "Ipoh" is', () => {
    assert.deepEqual(match('Harga perak dan emas naik hari ini'), [], 'lowercase silver is not Perak');
    assert.deepEqual(match('Kerajaan Perak lulus bajet'), ['Perak'], 'the state, capitalised, matches');
    assert.ok(match('Pekan Ipoh banjir').includes('Perak'), 'the city resolves to Perak');
});

test('geocode: a town belongs to exactly one state (no cross-matching)', () => {
    assert.deepEqual(match('Ipoh'), ['Perak']);
    assert.deepEqual(match('Seremban'), ['Negeri Sembilan']);
    assert.deepEqual(match('Kuala Terengganu'), ['Terengganu']);
    assert.equal(match('A quiet day with no place named anywhere').length, 0);
});

test('regionByName resolves known states and rejects the unknown', () => {
    assert.equal(regionByName('Sarawak')?.name, 'Sarawak');
    assert.equal(regionByName('Atlantis'), null);
});
