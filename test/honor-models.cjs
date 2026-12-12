'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { honorModels, honorName } = require('../src/honor-models.cjs');
const { modelGroups, profile } = require('../src/catalog.cjs');

// The names of the Honor models.
//
// The phones of the Chinese market are not in the Google Play catalogue, so
// the code of the model is the only thing the phone says about itself. The
// table turns that code into the name the phone is sold under.

test('the code of a model is turned into the name it is sold under', () => {
  assert.equal(honorName('AAP-AN00'), 'HONOR WIN');
  assert.equal(honorName('AAK-AN00'), 'HONOR WIN RT');
  assert.equal(honorName('ABR-AN00'), 'HONOR X70i');
  assert.equal(honorName('MEY-AN00'), 'HONOR 500');
});

test('the code is looked up without regard to how it is written', () => {
  assert.equal(honorName('aap-an00'), 'HONOR WIN');
  assert.equal(honorName('AAP-an00'), 'HONOR WIN');
  assert.equal(honorName('  AAP-AN00  '), 'HONOR WIN');
});

test('a model that is not known has no name', () => {
  assert.equal(honorName('XXX-AN00'), '');
  assert.equal(honorName(''), '');
  assert.equal(honorName('   '), '');
  assert.equal(honorName(null), '');
  assert.equal(honorName(undefined), '');
});

test('the table says no model twice', () => {
  // A model that is written down twice is written down twice by mistake, and
  // the second one quietly wins. The table is read as a map, so a duplicate
  // key is not an error, it is a wrong answer.
  //
  // One code is written down twice on purpose: the Honor sells the same
  // phone under two names, and both names are kept in one entry.
  const source = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'src', 'honor-models.cjs'), 'utf8');
  const keys = [...source.matchAll(/^\s*'([^']+)':/gm)].map((match) => match[1]);
  const seen = new Set();
  const repeated = [];
  for (const key of keys) {
    if (seen.has(key)) repeated.push(key);
    seen.add(key);
  }
  assert.deepEqual(repeated, [], 'the same model is written down twice.');
});

test('every name in the table is a name', () => {
  for (const [model, entry] of Object.entries(honorModels)) {
    const names = Array.isArray(entry) ? entry : [entry];
    for (const name of names) {
      assert.ok(name.length > 2, model + ' has no name.');
      assert.match(name, /^HONOR /, model + ' is not named as a Honor.');
      // A name in Chinese is a name, but the app shows a name in the
      // language of the person using it.
      assert.doesNotMatch(name, /[\u3400-\u9fff\uf900-\ufaff]/, model + ' has a Chinese name.');
    }
  }
});

test('a tablet is marked as a tablet', () => {
  // A tablet is not a phone, and the app shows it in the place where phones
  // are shown. The name carries the mark, because the phone itself cannot
  // be asked what it is.
  const tablets = Object.entries(honorModels).filter(([, name]) => name.includes('(tablet)'));
  assert.ok(tablets.length > 0, 'the table knows of no tablet.');
  for (const [model] of tablets) {
    assert.match(honorName(model), /\(tablet\)$/);
  }
});

test('a phone that says its own name in Chinese is given the name of the table', () => {
  // The Honor keeps the name it is sold under in "ro.config.marketing_name",
  // and that name is in Chinese. The table knows the name in English, and
  // the app shows that one.
  const result = profile('AAP-AN00', {
    marketingName: '荣耀WIN',
    configName: '荣耀WIN',
    vendorModel: 'AAP-AN00',
  });
  assert.equal(result.title, 'HONOR WIN');
  assert.equal(result.brand, 'Honor');
  assert.equal(result.style, 'phone');
});

test('the table of the maker is the name that is shown', () => {
  // The maker's own table is the authority on what a phone is called, so
  // its name is used even when the phone says something for itself. The
  // phone is asked for a name only when the table does not know it.
  const result = profile('BVL-AN16', {
    marketingName: 'Magic6 Pro',
    configName: '',
    vendorModel: 'BVL-AN16',
  });
  assert.equal(result.title, 'HONOR Magic6 Pro');
  assert.equal(result.brand, 'Honor');
});

test('a model that is not in the table keeps the name the phone gives', () => {
  const result = profile('ZZZ-AN00', {
    marketingName: 'Some Phone',
    configName: '',
    vendorModel: 'ZZZ-AN00',
  });
  assert.equal(result.title, 'Some Phone');
});

// Every phone that the app names must also have a picture to show.
//
// A phone without a picture is a phone the app cannot draw, so a model that
// the table of the maker names has to carry the address of a picture of it.
test('a phone that the table names carries a picture', () => {
  const withPicture = new Set();
  for (const group of modelGroups) {
    if (!group.photo) continue;
    for (const model of group.models) withPicture.add(model.toUpperCase());
  }
  // The models the app has a picture of its own for.
  const named = ['AAP-AN00', 'AAK-AN00', 'ABR-AN00', 'MEY-AN00', 'MAA-AN00', 'ELI-AN00'];
  for (const model of named) {
    assert.ok(withPicture.has(model), model + ' is named but has no picture.');
  }
});

test('the picture of a phone is the picture of the maker', () => {
  const result = profile('AAP-AN00', { marketingName: '荣耀WIN' });
  assert.match(result.photo, /^https:\/\/www-file\.honor\.com\//);
  // The picture has to be there for the app to look it up.
  assert.equal(result.catalogPhoto, true);
});
