'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const { modelPhotographs, findPhoto, licensedPhoto, nameRank, searchTerms, queriesFor, aboutPhone, showableName } = require('../src/photo-search.cjs');
const { aboutThePhone, categoriesOf, namesThePhoneAlone } = require('../src/photo-categories.cjs');
const table = require('../src/photo-table.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const assets = path.join(root, 'assets');
const tableFile = path.join(assets, 'phone-photos.json.gz');

// The picture of a file on Commons.
const commonsFile = (overrides = {}) => ({
  thumburl: 'https://upload.wikimedia.org/example.jpg',
  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Example_9.png',
  extmetadata: {
    LicenseShortName: { value: 'CC BY-SA 4.0' },
    LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
    Artist: { value: '<b>Photographer</b>' },
  },
  ...overrides,
});

// The answer of the server about the categories of a file.
const commonsCategories = (names) => ({
  query: {
    pages: [{
      pageid: 1,
      ns: 6,
      title: 'File:Example 9.png',
      categories: names.map((name) => ({ ns: 14, title: name })),
    }],
  },
});

test('a picture with a licence that allows it is kept', () => {
  const photo = licensedPhoto(commonsFile());
  assert.equal(photo.license, 'CC BY-SA 4.0');
  assert.equal(photo.author, 'Photographer');
});

test('the address of the licence is always https', () => {
  // Commons gives the address of a licence with http as well as with https,
  // and the app only opens a licence over https. An http address would leave
  // the credit with no link at all.
  const photo = licensedPhoto(commonsFile({
    extmetadata: {
      LicenseShortName: { value: 'CC BY-SA 3.0' },
      LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/3.0/' },
      Artist: { value: 'Photographer' },
    },
  }));
  assert.ok(photo, 'the picture was refused over the address of its licence.');
  assert.equal(photo.licenseUrl, 'https://creativecommons.org/licenses/by-sa/3.0/');
});

test('a picture whose licence does not allow it is refused', () => {
  const licence = (value) => commonsFile({
    extmetadata: { LicenseShortName: { value }, LicenseUrl: { value: '' }, Artist: { value: 'Photographer' } },
  });
  assert.equal(licensedPhoto(licence('CC BY-NC 4.0')), undefined);
  assert.equal(licensedPhoto(licence('Fair use')), undefined);
  assert.equal(licensedPhoto(licence('CC BY 4.0')), undefined, 'a credit with no author cannot be shown.');
});

test('a picture from another host is refused', () => {
  assert.equal(licensedPhoto(commonsFile({ thumburl: 'https://example.org/example.jpg' })), undefined);
  assert.equal(licensedPhoto(commonsFile({ descriptionurl: 'https://example.org/page' })), undefined);
});

test('a public domain picture is kept without an author', () => {
  const photo = licensedPhoto(commonsFile({
    extmetadata: { LicenseShortName: { value: 'Public domain' }, LicenseUrl: { value: '' }, Artist: { value: '' } },
  }));
  assert.equal(photo.license, 'Public domain');
});

test('the whole name of the phone has to be in the name of the file', () => {
  assert.equal(nameRank('Samsung Galaxy S25 Ultra', 'Galaxy S25 Ultra'), 2,
    'the name of the maker in front is not another phone, so the file is still the right one.');
  assert.equal(nameRank('Galaxy S25 Ultra (front).png', 'Galaxy S25 Ultra'), 1);
  assert.equal(nameRank('Galaxy S25 base', 'Galaxy S25 Ultra'), 9,
    'the file of another phone is never the picture of this one.');
});

test('the file of a bigger phone is not the picture of the plain one', () => {
  // The name of the bigger phone carries the name of the plain one, so
  // without this rule the plain phone would wear the picture of the Ultra.
  assert.equal(nameRank('Samsung Galaxy S24 Ultra', 'Galaxy S24'), 9);
  assert.equal(nameRank('Samsung Galaxy A54 5G', 'Galaxy A54'), 9);
  // The name of the maker in front is not another phone, so the file is
  // still the right one.
  assert.ok(nameRank('Samsung Galaxy S24', 'Galaxy S24') < 9);
});

test('the name is looked for with the maker in front of it', () => {
  assert.deepEqual(searchTerms('Galaxy S24', 'Samsung'), ['Galaxy S24', 'Samsung Galaxy S24']);
  assert.deepEqual(searchTerms('Samsung Galaxy S24', 'Samsung'), ['Samsung Galaxy S24']);
});

test('a short name needs the maker in the name of the file', () => {
  // The name "G2" is inside the name of a photograph of a locomotive, so
  // only a file that carries the maker as well can be the picture of the
  // phone.
  assert.equal(aboutPhone('Locomotive TEM2M-063 2006 G2', 'G2', 'Benco'), false);
  assert.equal(aboutPhone('Benco G2', 'G2', 'Benco'), true);
  assert.equal(aboutPhone('G2', 'G2', 'Benco'), false,
    'the maker has to be in the file, not only in the name of the phone.');
});

test('a name that carries no number needs the maker as well', () => {
  // Samsung sold a phone called "Absolute", and Commons has a photograph of
  // a town called "Absolute Mississauga". Only a file that carries the maker
  // can be the picture of the phone.
  assert.equal(aboutPhone('Absolute Mississauga May 2012', 'Absolute', 'Samsung'), false);
  assert.equal(aboutPhone('Samsung Absolute', 'Absolute', 'Samsung'), true);
});

test('a name that carries a number stands on its own', () => {
  assert.equal(aboutPhone('Galaxy A03 Core', 'Galaxy A03 Core', 'Samsung'), true);
  assert.equal(aboutPhone('Samsung Galaxy A05 2024', 'Galaxy A05', 'Samsung'), true);
});

test('a name that is only a part of the file is refused', () => {
  // The name of the phone has to be a large part of the name of the file,
  // so that a short name does not match every file on the server. The maker
  // in front of the name does not count against it.
  assert.equal(nameRank('A103 südlich der Friedenauer Brücke 20141001 1', 'A103'), 9);
  assert.ok(nameRank('Samsung Galaxy A10', 'Galaxy A10', 'Samsung') < 9,
    'the maker in front of the name does not count against the phone.');
});

test('a thing in the world is not a phone', () => {
  assert.equal(showableName('Locomotive TEM2M-063 2006 G2'), false);
  assert.equal(showableName('D cursiva'), false);
  assert.equal(showableName('Samsung Galaxy S24'), true);
});

test('a car is not a phone, however the make is written', () => {
  // "Phantom6" is a phone of the catalogue, and the file of a Rolls-Royce
  // Phantom 6 was found for it. The make is written without a space and
  // joined to the model, with a space, and with a mark between the words.
  assert.equal(showableName('RollsRoycePhantom6.JPG'), false);
  assert.equal(showableName('Rolls-Royce Phantom 6'), false);
  assert.equal(showableName('MercedesBenzW123.JPG'), false);
  assert.equal(showableName('Aston Martin DB11'), false);
  // The phone is still the phone.
  assert.equal(showableName('Samsung Galaxy A02'), true);
  assert.equal(showableName('Xiaomi Redmi Note 13 Pro'), true);
});

test('a phone whose name is also the name of a car is still a phone', () => {
  // "Mini" and "Smart" are the names of cars and are also the names of many
  // phones. A rule that refused them would have taken ten good pictures out
  // of the table for one bad one.
  assert.equal(showableName('Samsung Galaxy Mini'), true);
  assert.equal(showableName('Samsung Galaxy S5 Mini'), true);
  assert.equal(showableName('Infinix Smart 4 Plus'), true);
  assert.equal(showableName('Smart 3'), true);
  assert.equal(showableName('realme Smart TV'), true);
  assert.equal(showableName('Honor 400 Smart'), true);
  assert.equal(showableName('SmartWatch 3'), true);
});

test('one side of the phone is not the phone, in any language', () => {
  // The photographs on Commons are made in every language, and the words for
  // the front and the back of the phone are in the name of the file. The
  // Chinese words are written without a mark between them and the name, so
  // they arrive joined to it: "XPERIA Z5正面" is the front of the phone.
  assert.equal(showableName('XPERIA Z5正面'), false);
  assert.equal(showableName('XPERIA Z5背面'), false);
  assert.equal(showableName('Redmi Note 14 Pro+正面 - 2024-09-27'), false);
  assert.equal(showableName('Redmi K20 Pro 正面息屏照'), false);
  // And the phone itself is still the phone.
  assert.equal(showableName('XPERIA Z5'), true);
  assert.equal(showableName('Redmi Note 14 Pro'), true);
});

test('a camera is not the phone', () => {
  // A camera is named after its series, and the catalogue has phones of the
  // same names. "Alpha 100" and "Alpha 200" are phones of Starlight, and
  // "Rebel 3" is a phone of LGE, but the files that were found for them
  // were photographs of cameras: "Sony Alpha 100" and "Sony alpha 200" are
  // Sony cameras, and "Jan Rebel-3" is a Canon camera.
  //
  // The maker in front of the name is what tells the two apart, so a file
  // of a camera has to carry the maker of the phone.
  assert.equal(nameRank('Sony Alpha 100 (20180918 085624)', 'Alpha 100', 'Starlight'), 9);
  assert.equal(nameRank('Sony alpha 200', 'Alpha 200', 'Starlight'), 9);
  assert.equal(nameRank('Jan Rebel-3', 'Rebel 3', 'LGE'), 9);
  // The maker of the camera has to be the maker of the phone.
  assert.ok(nameRank('Canon Rebel 3', 'Rebel 3', 'Canon') < 9,
    'the file of a camera of the maker of the phone was refused.');
  // And the phone itself is still the phone.
  assert.ok(nameRank('Sony Xperia Z5', 'Xperia Z5', 'Sony') < 9,
    'the picture of a Sony phone was refused.');
  assert.ok(nameRank('Canon PowerShot G7 X Mark II', 'G7 X Mark II', 'Canon') < 9,
    'the picture of a Canon camera was refused.');
});

test('a phone is not a camera because its maker makes cameras too', () => {
  // Sony makes phones and cameras, so a file with "Sony" in it is not
  // refused for that alone. Only the name of the series tells the two
  // apart, and only when the maker of the phone is not in the file.
  assert.ok(nameRank('Sony alpha 200', 'Alpha 200', 'Sony') < 9,
    'the file of a Sony phone was refused for carrying "Sony" in it.');
  // The maker of the phone has to be in the file when the name is the name
  // of a series of cameras.
  assert.equal(nameRank('Sony alpha 200', 'Alpha 200', 'Starlight'), 9);
});

test('a part of the phone is not the phone', () => {
  // A crop of the phone, a half of it, and the phone taken apart.
  assert.equal(showableName('Bagian atas Samsung galaxy A04e'), false);
  assert.equal(showableName('Samsung Galaxy A5 (2017) (Black Sky) - Bottom'), false);
  assert.equal(showableName('Samsung Galaxy A40 – Innenleben 20240519'), false);
  assert.equal(showableName('Samsung Galaxy A72 (cropped)'), false);
  // One side of the phone rather than the whole of it.
  assert.equal(showableName('Galaxy A26 5G (Back)'), false);
  assert.equal(showableName('Samsung Galaxy A30s (front)'), false);
  assert.equal(showableName('Back of the Samsung Galaxy A54 5G'), false);
  assert.equal(showableName('Samsung Galaxy A5 (2017) (Black Sky) - Right'), false);
});

test('a picture of what the phone does is not the phone', () => {
  // The voice assistant, and a picture of the screen of the phone.
  assert.equal(showableName('S Voice of Samsung Galaxy Core.'), false);
  assert.equal(showableName('Bixby on Galaxy S22'), false);
  assert.equal(showableName('Samsung Galaxy S22 screenshot'), false);
});

test('a person with the phone is not the phone', () => {
  // A person in a street, with the phone in their hand.
  assert.equal(showableName('Updating Samsung Galaxy A20e, Winschoten (2019) 05'), false);
  // A close look at the camera of the phone rather than at the phone.
  assert.equal(showableName("Close angled view of a Samsung Galaxy A12's Camera"), false);
  // A phone in a shop window.
  assert.equal(showableName('Redmi Note 14 Pro Plus Xiaomi Store'), false);
});

test('the plain picture of the phone is kept', () => {
  // The rules that refuse the parts of the phone must not refuse the whole
  // of it, or the table would be empty.
  assert.equal(showableName('Samsung Galaxy A03 2022'), true);
  assert.equal(showableName('Samsung Galaxy A14 5G'), true);
  assert.equal(showableName('Samsung Galaxy A54 5G'), true);
  assert.equal(showableName('Galaxy A20e'), true);
  assert.equal(showableName('Samsung Galaxy A5 2016'), true);
  assert.equal(showableName('Samsung Galaxy A73 5G (09-11-2022)'), true);
});

test('the search finds the file of the phone and keeps the licence', async () => {
  const fetch = async (address) => {
    if (String(address).includes('prop=categories')) {
      return Response.json(commonsCategories(['Example 9']));
    }
    return Response.json({
      query: { pages: { 1: { title: 'File:Example 9.png', imageinfo: [commonsFile()] } } },
    });
  };
  const photo = await findPhoto(fetch, 'Example 9');
  assert.equal(photo.file, 'Example 9');
  assert.equal(photo.license, 'CC BY-SA 4.0');
  assert.equal(photo.source, 'https://commons.wikimedia.org/wiki/File:Example_9.png');
});

test('the search refuses a file whose licence does not allow it', async () => {
  const fetch = async () => Response.json({
    query: { pages: { 1: { title: 'File:Example 9.png', imageinfo: [commonsFile({
      extmetadata: { LicenseShortName: { value: 'CC BY-NC 4.0' }, LicenseUrl: { value: '' }, Artist: { value: 'Photographer' } },
    })] } } },
  });
  assert.equal(await findPhoto(fetch, 'Example 9'), undefined);
});

test('the search refuses a file that is not a picture of the phone', async () => {
  const fetch = async () => Response.json({
    query: { pages: { 1: { title: 'File:Example 9 unboxing.jpg', imageinfo: [commonsFile()] } } },
  });
  assert.equal(await findPhoto(fetch, 'Example 9'), undefined);
});

test('the search refuses a file whose categories say it is of something else', async () => {
  // The name of the file says the phone, but the categories say the picture
  // is of a person. The categories are what the picture is of, so the file
  // is refused.
  const fetch = async (address) => {
    if (String(address).includes('prop=categories')) {
      return Response.json(commonsCategories(['Arsen Pavlov']));
    }
    return Response.json({
      query: { pages: { 1: { title: 'File:Example 9.png', imageinfo: [commonsFile()] } } },
    });
  };
  assert.equal(await findPhoto(fetch, 'Example 9'), undefined);
});

test('the search gives up when the server does not answer', async () => {
  // A request that never answers must not hold the run up. The wait is
  // bounded, so the search gives the name up and moves on to the next one.
  const fetch = () => new Promise(() => {});
  const started = Date.now();
  assert.equal(await findPhoto(fetch, 'Example 9', '', { limit: 200 }), undefined);
  const waited = Date.now() - started;
  assert.ok(waited < 5_000, 'the search waited ' + waited + ' ms for a server that said nothing.');
});

test('the search carries on when one of its requests hangs', async () => {
  // The first request never answers and the second one does, so the search
  // must still find the picture rather than give the whole name up. The name
  // "Example9" is looked for twice: once as it is written and once with a
  // space before the number, which is how the name is often written.
  let calls = 0;
  const fetch = async (address) => {
    if (String(address).includes('prop=categories')) {
      return Response.json(commonsCategories(['Example 9']));
    }
    calls += 1;
    if (calls === 1) return new Promise(() => {});
    return Response.json({
      query: { pages: { 1: { title: 'File:Example 9.png', imageinfo: [commonsFile()] } } },
    });
  };
  const photo = await findPhoto(fetch, 'Example9', '', { limit: 200 });
  assert.ok(calls >= 2, 'the search did not try again after the request that hung.');
  assert.ok(photo, 'the search gave the name up even though the second request answered.');
  assert.equal(photo.file, 'Example 9');
});

test('the first query of a name is the name as it was given', () => {
  // The long run asks for the first query only, so the first query has to
  // be the name itself and not some other form of it.
  assert.equal(queriesFor('Samsung Galaxy S24 Ultra', 'Samsung')[0], 'Samsung Galaxy S24 Ultra');
  assert.equal(queriesFor('Xperia 1 VII', 'Sony')[0], 'Xperia 1 VII');
  assert.equal(queriesFor('iPhone 15 Pro Max', 'Apple')[0], 'iPhone 15 Pro Max');
  assert.equal(queriesFor('HONOR Magic7 Pro', 'HONOR')[0], 'HONOR Magic7 Pro');
});

test('the search may be asked for one query only', () => {
  // The long run over thirty-seven thousand names asks for the first query
  // only, so the cap has to hold the number of requests down.
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    return Response.json({ query: { pages: {} } });
  };
  return findPhoto(fetch, 'Example 9', 'Example', { queries: 1 }).then(() => {
    assert.equal(calls, 1, 'the search asked for more than one query.');
  });
});

test('the search asks for every query when it is not told to stop', () => {
  // The search of the app itself is not capped: it has to try the name with
  // the maker in front of it and the name with a space before the number.
  // The name here is one that makes several queries: the maker is not
  // already a prefix of it, and the number is written without a space.
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    return Response.json({ query: { pages: {} } });
  };
  return findPhoto(fetch, 'Magic7 Pro', 'HONOR').then(() => {
    assert.ok(calls > 1, 'the search asked for only one query.');
  });
});

test('a name of nothing but digits is never the picture of a phone', () => {
  // The catalogue holds rows whose name is a bare number: "102017" of
  // Wishtel, "666770" of Bergstrom, "100071486" of onn. Those are the
  // numbers of devices, not names, and the numbers of many other things on
  // Commons. The table held a photograph of a windmill for one of them, a
  // video effect for another, and a basketball game for the third.
  assert.equal(nameRank('Wilton Windmill - geograph.org.uk - 666770', '666770'), 9);
  assert.equal(nameRank('Effect 20190609 102017', '102017'), 9);
  assert.equal(nameRank('Milwaukee Bucks vs Seattle SuperSonics - February 14th, 2006 (100071486)', '100071486'), 9);
  assert.equal(aboutPhone('Wilton Windmill - geograph.org.uk - 666770', '666770', 'BERGSTROM'), false);
  // The maker does not save it, because the maker of such a row is a bare
  // code as well.
  assert.equal(aboutPhone('onn. 100071486', '100071486', 'onn.'), false);
});

test('the server is not asked about a name of nothing but digits', () => {
  // A search for "666770" is a search for a number of the catalogue, and the
  // server answers it with a photograph of a windmill. The request is not
  // made at all.
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    return Response.json({ query: { pages: {} } });
  };
  return findPhoto(fetch, '666770', 'BERGSTROM').then((photo) => {
    assert.equal(photo, undefined, 'a picture was found for a name of nothing but digits.');
    assert.equal(calls, 0, 'the server was asked about a name of nothing but digits.');
  });
});

test('a name that carries a digit and a word is still looked for', () => {
  // The rule is about names of nothing but digits, and not about names that
  // begin with one. "5-Inches" and "50 Platinum" are names.
  assert.ok(nameRank('5 inches', '5-Inches') < 9, 'the name "5-Inches" was refused.');
  assert.ok(nameRank('Phone archos 50 platinum', '50 Platinum') < 9, 'the name "50 Platinum" was refused.');
  assert.ok(aboutPhone('5 inches', '5-Inches', 'Upserve'), true);
});

test('the table holds no name of nothing but digits', () => {
  // The table that ships with the app must not hold a number as a name of a
  // phone. A row like that shows the picture of something else.
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(tableFile)).toString('utf8'));
  const numbers = Object.keys(rows).filter((name) => /^[0-9]+$/.test(name.trim()));
  assert.deepEqual(numbers, [], 'the table holds names of nothing but digits: ' + numbers.join(', '));
});

test('the table is a file of names and pictures', () => {
  assert.ok(fs.existsSync(tableFile), 'the table of the pictures is not there.');
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(tableFile)).toString('utf8'));
  assert.ok(Object.keys(rows).length > 0, 'the table is empty.');
  for (const [name, photo] of Object.entries(rows)) {
    assert.ok(name, 'a row of the table has no name.');
    assert.ok(photo.file, 'the picture of ' + name + ' has no file.');
    assert.ok(photo.url.startsWith('https://'), 'the picture of ' + name + ' has no address.');
    assert.ok(photo.source.startsWith('https://commons.wikimedia.org/'),
      'the picture of ' + name + ' does not come from Commons.');
    assert.ok(photo.license, 'the picture of ' + name + ' has no licence.');
    assert.ok(/^(?:Public domain|CC0|CC BY(?:-SA)? [\d.]+)/i.test(photo.license),
      'the licence of ' + name + ' is one that does not allow it to be shown: ' + photo.license);
    if (/^CC BY/i.test(photo.license)) {
      assert.ok(photo.author, 'the picture of ' + name + ' has no author to name.');
      assert.ok(photo.licenseUrl.startsWith('https://creativecommons.org/'),
        'the licence of ' + name + ' has no address.');
    }
  }
});

test('the table is looked up by the name of the phone', () => {
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(tableFile)).toString('utf8'));
  const name = Object.keys(rows)[0];
  assert.ok(table.lookup(name), 'the table did not give the picture of ' + name + '.');
  assert.equal(table.lookup(name).license, rows[name].license);
  assert.equal(table.lookup('a phone that is not in the table at all'), undefined);
});

test('the table is looked up however the name is written', () => {
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(tableFile)).toString('utf8'));
  const name = Object.keys(rows)[0];
  assert.ok(table.lookup(name.toUpperCase()), 'the name was not found in another case.');
  assert.ok(table.lookup(name.replace(/ /g, '-')), 'the name was not found with a dash.');
});

test('the app asks the table before it goes to the internet', () => {
  assert.ok(main.includes('photoTable.lookup'), 'the table of the pictures is never asked.');
  assert.ok(main.includes("require('./photo-table.cjs')"), 'the table of the pictures is not loaded.');
});

test('the table comes with the app', () => {
  const packager = fs.readFileSync(path.join(root, 'scripts', 'package.cjs'), 'utf8');
  assert.ok(packager.includes('phone-photos.json.gz'), 'the table of the pictures is not carried by the app.');
});

test('the categories of a file say what the picture is of', () => {
  // A file filed under the phone itself, or under phones in general, is a
  // photograph of a phone.
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Samsung Galaxy A03s']), true);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Black mobile phones']), true);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Front of smartphones']), true);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['People holding smartphones']), true);
  // A file filed under something else is a photograph of that something.
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Arsen Pavlov']), false);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Blu (rapper)']), false);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Legion of Honor 10']), false);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s', ['Han Dynasty - Bronze scale armor']), false);
});

test('a category of a place does not say the picture is of something else', () => {
  // A photograph of a phone that Commons filed under the county it was taken
  // in is still a photograph of the phone. The category says where, and not
  // what.
  assert.equal(aboutThePhone('Motorola Droid Turbo', 'Droid Turbo',
    ['Prince William County, Virginia']), true);
  assert.equal(aboutThePhone('Galaxy A52', 'Galaxy A52', ['Starlight, Indiana']), true);
});

test('the categories that say nothing at all are not read', () => {
  // The licence, the upload, the bookkeeping of the server: none of these
  // say what the picture is of.
  assert.equal(aboutThePhone('Galaxy A03s', 'Galaxy A03s',
    ['CC-BY-SA-4.0', 'Self-published work', 'All media needing categories as of 2026']), true);
});

test('a watch is a watch', () => {
  // A row about a watch is not wrong because the picture is of a watch.
  assert.equal(aboutThePhone('SmartWatch 3', 'SmartWatch 3', ['Watches on wrist']), true);
  assert.equal(aboutThePhone('Galaxy Watch6 Classic', 'Galaxy Watch6 Classic',
    ['Samsung Galaxy Watch 6']), true);
  // And the number may follow the word with no mark between them.
  assert.equal(aboutThePhone('SmartWatch 3', 'SmartWatch 3', ['Unknown']), false,
    'a file with nothing to say about it is not a picture of the watch.');
});

test('a tablet is not a phone', () => {
  // A row whose model is a tablet is not a row of a phone, whatever the file
  // is called.
  assert.equal(aboutThePhone('Samsung Galaxy Tab A 10.1', 'Galaxy Tab A 10.1',
    ['Samsung Galaxy Tab A 10.1 (2019)']), false);
  assert.equal(aboutThePhone('Samsung Galaxy Tab S8', 'Galaxy Tab S8',
    ['Samsung Galaxy Tab S8']), false);
  assert.equal(aboutThePhone('Sony Xperia Z3 Tablet Compact', 'Xperia Z3 Tablet Compact',
    ['Sony Xperia']), false);
  assert.equal(aboutThePhone('Realme Smart TV', 'realme Smart TV', ['Smart TV']), false);
});

test('a picture of several devices is a picture of the one that is wanted', () => {
  // The file is a picture of a table of devices, and the row that wants the
  // Z Flip 5 is in it. The name of the file says "Galaxy Tab S9", and the
  // rule that refuses a tablet must not refuse this row.
  const file = 'SAMSUNG Galaxy Tab S9, SAMSUNG W24, (FROM SAMSUNG Galaxy Z Fold 5), '
    + 'SAMSUNG W24 FLIP (FROM SAMSUNG Galaxy Z Flip 5) & SAMSUNG Galaxy Watch 6 Classic';
  assert.equal(aboutThePhone(file, 'Galaxy Z Flip5', ['Samsung Galaxy Z Flip 5']), true);
  assert.equal(aboutThePhone(file, 'Galaxy Watch6 Classic', ['Samsung Galaxy Watch 6']), true);
  // But a file that names one tablet and one place is a picture of that one
  // tablet, and the row that wants it is refused.
  assert.equal(aboutThePhone('Samsung Galaxy Tab A 10.1 (2019), Oude Pekela',
    'Galaxy Tab A 10.1', ['Samsung Galaxy Tab A 10.1 (2019)']), false);
});

test('the name of a category names the phone when it is a maker and a model', () => {
  assert.equal(namesThePhoneAlone('Samsung Galaxy A03s', 'Galaxy A03s'), true);
  assert.equal(namesThePhoneAlone('Sony Xperia Z3 Compact', 'Xperia Z3 Compact'), true);
  assert.equal(namesThePhoneAlone('Moto G5', 'Moto G5'), true);
  // A name that carries more than the maker and the model is not the name
  // of a phone.
  assert.equal(namesThePhoneAlone('Prince William County, Virginia', 'Droid Turbo'), false);
  assert.equal(namesThePhoneAlone('Han Dynasty - Bronze scale armor', 'Armor 15'), false);
});

test('the categories of a file are asked for by their exact title', async () => {
  // A title without the mark that says it is a file answers "missing", and
  // so does a title with the wrong mark.
  let asked = '';
  const fetch = async (address) => {
    asked = String(address);
    return Response.json(commonsCategories(['Example 9']));
  };
  const categories = await categoriesOf(fetch, 'File:Example 9.png');
  assert.deepEqual(categories, ['Example 9']);
  assert.ok(asked.includes('titles=File%3AExample+9.png'), 'the wrong title was asked for: ' + asked);
  assert.ok(asked.includes('prop=categories'), 'the categories were not asked for.');
});

test('a file with no categories is not a picture of the phone', () => {
  // Commons knows nothing about the file, so the rule cannot say that the
  // picture is of the phone.
  assert.equal(aboutThePhone('Galaxy A03s', 'Galaxy A03s', []), false);
});

test('a category of a thing is a picture of that thing', () => {
  // Nothing in the categories says the picture is of a phone, so the
  // categories that remain must not name a thing. A file called "Penguin1"
  // whose categories are the two kinds of penguin is a picture of a
  // penguin, and the maker's name in the file does not save it.
  assert.equal(aboutThePhone('Penguin1', 'Penguin1',
    ['Pygoscelis papua', 'Aptenodytes patagonicus in zoos']), false);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s',
    ['Egg yolk', 'Raw eggs']), false);
  assert.equal(aboutThePhone('Samsung Galaxy A03s', 'Galaxy A03s',
    ['Churches in Slovenia']), false);
});

test('a category of a time or a place does not say the picture is of a thing', () => {
  // A category of a time says when the picture was taken, and a category
  // of a place says where. Neither says what the picture shows, so neither
  // may be held against the file.
  assert.equal(aboutThePhone('Galaxy A52', 'Galaxy A52', ['October 2024 in Dongguan']), true);
  assert.equal(aboutThePhone('Galaxy A52', 'Galaxy A52',
    ['China photographs taken on 2024-10-02']), true);
  assert.equal(aboutThePhone('Galaxy A52', 'Galaxy A52', ['Location not applicable']), true);
  assert.equal(aboutThePhone('Galaxy A52', 'Galaxy A52', ['Dongguan']), true);
});

test('a picture of a screen is a picture of the phone when the file names it', () => {
  // A screenshot is not a photograph of a phone — but a file whose name is
  // the name of the phone and whose only category is "Screenshots" is a
  // picture of that phone.
  assert.equal(aboutThePhone('SamsungGalaxyA02', 'Galaxy A02', ['Screenshots']), true);
  // A file that only mentions the phone is a picture of the screen and not
  // of the phone.
  assert.equal(aboutThePhone('Bundesweiter Warntag 2023, Cell Broadcast, Android, moto g52',
    'moto g52', ['Screenshots']), false);
});

test('the builder asks for the categories and refuses a picture of something else', () => {
  const builder = fs.readFileSync(path.join(root, 'scripts', 'make-phone-photo-table.cjs'), 'utf8');
  assert.ok(builder.includes('aboutThePhone'), 'the builder does not read the categories.');
  assert.ok(builder.includes('categoriesOf'), 'the builder does not ask for the categories.');
});

test('the builder writes the categories into the rows of the table', () => {
  // The check proves the rule over the whole table, and it can only do
  // that if the categories travel with the row. A row built without them
  // would be a row the check cannot read.
  //
  // There are two places a row is written: the row that is already in the
  // table and is kept, and the row that is found anew.
  const builder = fs.readFileSync(path.join(root, 'scripts', 'make-phone-photo-table.cjs'), 'utf8');
  assert.ok(builder.includes('table[tight(entry.title)] = { ...photo, categories }'),
    'the builder does not carry the categories into the row that is kept.');
  assert.ok(builder.includes('photo: { ...photo, categories }'),
    'the builder does not carry the categories into the row that is found.');
});

test('every picture in the shipped table is of the phone of its row', () => {
  // The table carries the categories of every file, so the rule that kept
  // the pictures of other things out of the table can be run over the whole
  // table at once, offline. A row that does not pass is a picture of a
  // person, or of a landscape, or of a painting, and it should never have
  // been in the table.
  const plain = JSON.parse(zlib.gunzipSync(fs.readFileSync(tableFile)).toString('utf8'));
  const bad = [];
  for (const [name, photo] of Object.entries(plain)) {
    const list = Array.isArray(photo.categories) ? photo.categories : [];
    if (!list.length) { bad.push(name + ': no categories'); continue; }
    if (!aboutThePhone(photo.file, name, list)) bad.push(name + ': ' + photo.file);
  }
  assert.deepEqual(bad, [], 'these rows in the table are not pictures of the phone: '
    + bad.slice(0, 8).join(' / '));
});

test('the names of the dropped pictures are written down, so they are not looked for again', () => {
  // The builder looks for a name again only when the name is not in the
  // table and not in the file of the names that were looked for. A picture
  // that the categories refuse is a picture the search would find again, so
  // its name has to be written down.
  const plain = JSON.parse(zlib.gunzipSync(fs.readFileSync(tableFile)).toString('utf8'));
  const looked = JSON.parse(fs.readFileSync(path.join(assets, 'phone-photos-looked.json'), 'utf8'));
  const tight = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s._-]+/g, '');
  // The names that were looked for and had no picture are all still there.
  assert.ok(Object.keys(looked).length > 0, 'the file of the names that were looked for is empty.');
  // And the names of the rows of the table are not among them: a name in the
  // table is a name with a picture.
  const clash = Object.keys(plain).filter((name) => looked[tight(name)] !== undefined);
  assert.deepEqual(clash, [], 'these names are in the table and also written down as having no picture: '
    + clash.slice(0, 8).join(' / '));
});

test('runtime photo lookup skips drawings, other variants and group pictures and credits a camera photograph', async () => {
  const photo = commonsFile({ metadata: [{ name: 'Model', value: 'Camera' }] });
  const page = (title, info, category = 'Samsung Galaxy S24') => ({
    title: 'File:' + title + '.jpg', imageinfo: [info], categories: [{ title: 'Category:' + category }],
  });
  const responses = [
    [page('Galaxy S24', commonsFile())],
    [page('Samsung Galaxy S24 Ultra', photo), page('Galaxy S24+ and Galaxy S24', photo),
      page('Samsung Galaxy S24', photo, 'Screenshots'), page('Galaxy S24 (2024)', photo)],
  ];
  const calls = [];
  const fetch = async url => {
    calls.push(new URL(url).searchParams);
    return Response.json({ query: { pages: responses.shift() || [] } });
  };
  const lookup = modelPhotographs(fetch, 'Galaxy S24', 'Samsung', { source: 'https://commons.wikimedia.org/wiki/File:Galaxy_S24.png' });
  const first = await lookup.next();
  assert.equal(first.value?.author, 'Photographer');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].get('titles'), 'File:Galaxy S24.png');
  assert.match(calls[1].get('gsrsearch'), /Galaxy S24/);
  await lookup.return();
  assert.equal(nameRank('Galaxy S24+', 'Galaxy S24', 'Samsung'), 9);
  assert.equal(nameRank('Galaxy S24+和Galaxy S24', 'Galaxy S24', 'Samsung'), 9);
});
