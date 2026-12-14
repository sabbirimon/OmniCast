'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { profile } = require('../src/catalog.cjs');
const { findModel, findImage, readCatalog } = require('../src/model-database.cjs');
const { parseDetails } = require('../src/device-info.cjs');

const index = readCatalog(Buffer.from('\uFEFF' + [
  'Retail Branding,Marketing Name,Device,Model',
  'Example,"Example 7, International",example,7',
  'Example,Example 7 Lite,examplelite,7',
  'Example,,unknown,unknown',
  'Samsung,Galaxy A52,a52q,SM-A525F',
].join('\r\n'), 'utf16le'));

test('the catalog identifies exact hardware variants and keeps rows without product names', () => {
  assert.equal(findModel(index, '7', { manufacturer: 'Example', device: 'example' }).title, 'Example 7, International');
  assert.equal(findModel(index, '7', { manufacturer: 'Example', device: 'examplelite' }).title, 'Example 7 Lite');
  assert.equal(findModel(index, '7'), undefined);
  assert.equal(findModel(index, '7', { manufacturer: 'Example', device: 'new' }), undefined);
  assert.equal(findModel(index, 'unknown').brand, 'Example');
  assert.equal(profile('SM-A525F', { manufacturer: 'samsung', device: 'a52q' }, index).title, 'Galaxy A52');
  assert.equal(profile('M2101K7AI').title, 'Redmi Note 10');
  assert.equal(profile('M2101K7AI').retailBrand, 'Redmi');
  assert.equal(profile('M2101K7AJ').photo, '');
});

test('photo lookup checks exact entity, smartphone type, raster file, host and license', async () => {
  let image = 'Example phone.jpg';
  let host = 'upload.wikimedia.org';
  let title = 'Example 7 Lite';
  const fetch = async (address) => {
    const params = new URL(address).searchParams;
    const make = (value) => [{ mainsnak: { datavalue: { value } } }];
    const data = {
      wbsearchentities: { search: [{ id: 'Q12', label: title }, { id: 'Q13', label: 'Example 7 series' }] },
      wbgetentities: { entities: { Q12: { claims: { P31: make({ id: 'Q19723451' }), P18: make(image) } } } },
      query: { query: { pages: { 1: { imageinfo: [{
        thumburl: 'https://' + host + '/example.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Example_phone.jpg',
        extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
          Artist: { value: '<b>Photographer</b>' } },
      }] } } } },
    };
    return Response.json(data[params.get('action')]);
  };
  assert.equal((await findImage(fetch, 'Example 7 Lite')).author, 'Photographer');
  host = 'example.org';
  assert.equal(await findImage(fetch, 'Example 7 Lite'), undefined);
  host = 'upload.wikimedia.org';
  image = 'Illustration.svg';
  assert.equal(await findImage(fetch, 'Example 7 Lite'), undefined);
  image = 'Example phone.jpg';
  title = 'Example 7 Lite Pro';
  assert.equal(await findImage(fetch, 'Example 7 Lite'), undefined);
});

// The picture of a phone is looked for on Commons when Wikidata has none.
//
// Most phones have no picture in Wikidata, because Wikidata only keeps one
// for the models people write articles about. The pictures are on Commons,
// which has far more of them, so Commons is searched as well.
test('a phone with no picture in Wikidata is looked for on Commons', async () => {
  const searched = [];
  const fetch = async (address) => {
    const params = new URL(address).searchParams;
    const make = (value) => [{ mainsnak: { datavalue: { value } } }];
    if (params.get('action') === 'wbsearchentities') {
      return Response.json({ search: [{ id: 'Q12', label: 'Example 9', match: { text: 'Example 9' } }] });
    }
    if (params.get('action') === 'wbgetentities') {
      // The item is a phone, but it carries no picture of itself.
      return Response.json({ entities: { Q12: { claims: { P31: make({ id: 'Q19723451' }) } } } });
    }
    // The search of the files.
    searched.push(params.get('gsrsearch'));
    return Response.json({ query: { pages: { 1: { title: 'File:Example 9.png', imageinfo: [{
      thumburl: 'https://upload.wikimedia.org/example.png',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Example_9.png',
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        Artist: { value: '<b>Photographer</b>' } },
    }] } } } });
  };
  const photo = await findImage(fetch, 'Example 9');
  assert.equal(photo.author, 'Photographer');
  assert.ok(searched.some((query) => query.includes('Example 9')),
    'the files on Commons were never searched.');
});

// The name of a file is not always the plain name of the phone.
//
// The catalogue says "HONOR Magic7 Pro" and the file is called "Honor Magic
// 7 Pro", and the picture of a phone that came in a certain colour is
// filed as "Arrière du Google Pixel 10 Pro pierre de lune de 256 Go".
test('a file is found under the name of the phone however it is written', async () => {
  const fetch = async (address) => {
    const params = new URL(address).searchParams;
    const make = (value) => [{ mainsnak: { datavalue: { value } } }];
    if (params.get('action') === 'wbsearchentities') {
      return Response.json({ search: [{ id: 'Q12', label: 'HONOR Magic7 Pro', match: { text: 'HONOR Magic7 Pro' } }] });
    }
    if (params.get('action') === 'wbgetentities') {
      return Response.json({ entities: { Q12: { claims: { P31: make({ id: 'Q19723451' }) } } } });
    }
    return Response.json({ query: { pages: { 1: { title: 'File:Honor Magic 7 Pro (May 1, 2025).jpg', imageinfo: [{
      thumburl: 'https://upload.wikimedia.org/magic7.png',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Honor_Magic_7_Pro.jpg',
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        Artist: { value: 'Photographer' } },
    }] } } } });
  };
  const photo = await findImage(fetch, 'HONOR Magic7 Pro');
  assert.equal(photo.author, 'Photographer');
});

// The name of the phone has to be the whole name of the file.
//
// A file whose name carries "Galaxy S25" is not the picture of the "Galaxy
// S25 Ultra", and a file whose name carries "OnePlus 12" is not the picture
// of the "OnePlus 12" when the file is about a different phone.
test('a file of another phone is not used for this one', async () => {
  const fetch = async (address) => {
    const params = new URL(address).searchParams;
    const make = (value) => [{ mainsnak: { datavalue: { value } } }];
    if (params.get('action') === 'wbsearchentities') {
      return Response.json({ search: [{ id: 'Q12', label: 'Galaxy S25', match: { text: 'Galaxy S25' } }] });
    }
    if (params.get('action') === 'wbgetentities') {
      return Response.json({ entities: { Q12: { claims: { P31: make({ id: 'Q19723451' }) } } } });
    }
    return Response.json({ query: { pages: { 1: { title: 'File:Galaxy S25 base.png', imageinfo: [{
      thumburl: 'https://upload.wikimedia.org/s25.png',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Galaxy_S25_base.png',
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        Artist: { value: 'Photographer' } },
    }] } } } });
  };
  assert.equal(await findImage(fetch, 'Galaxy S25 Ultra'), undefined);
});

// A picture with a licence that does not allow it to be shown is not used,
// even when the file is the right one.
test('a file whose licence does not allow it is refused', async () => {
  const fetch = async (address) => {
    const params = new URL(address).searchParams;
    const make = (value) => [{ mainsnak: { datavalue: { value } } }];
    if (params.get('action') === 'wbsearchentities') {
      return Response.json({ search: [{ id: 'Q12', label: 'Example 9', match: { text: 'Example 9' } }] });
    }
    if (params.get('action') === 'wbgetentities') {
      return Response.json({ entities: { Q12: { claims: { P31: make({ id: 'Q19723451' }) } } } });
    }
    return Response.json({ query: { pages: { 1: { title: 'File:Example 9.png', imageinfo: [{
      thumburl: 'https://upload.wikimedia.org/example.png',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Example_9.png',
      extmetadata: { LicenseShortName: { value: 'CC BY-NC 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-nc/4.0' },
        Artist: { value: 'Photographer' } },
    }] } } } });
  };
  assert.equal(await findImage(fetch, 'Example 9'), undefined);
});

test('device details distinguish Wi-Fi identifiers and only accept explicitly reported IMEIs', () => {
  const detail = parseDetails(`android=12\nsoc=SM6150\ncpu=0-3,5-7\nPhysical size: 1080x2400\nPhysical density: 440\nMemTotal: 3677132 kB\n/dev/dm-9 47302460 10 7731316 84% /data/user/0\nlevel: 72\ntemperature: 335`,
    'WifiInfo MAC: 12:ab:34:cd:56:ef, BSSID: be:ef:00:00:00:00, Frequency: 5180 MHz, Tx Link speed: 433Mbps',
    'Factory MAC: 64:ab:34:cd:56:ef', 'IMSI: 420000000000001\nIMEI (slot 1): 490154203237518');
  assert.equal(detail.cpuCount, 7);
  assert.equal(detail.display, '1080x2400');
  assert.equal(detail.dataFreeKiB, 7731316);
  assert.equal(detail.temperature, 33.5);
  assert.equal(detail.wifiMac, '12:ab:34:cd:56:ef');
  assert.equal(detail.factoryWifiMac, '64:ab:34:cd:56:ef');
  assert.deepEqual(detail.imeis, ['490154203237518']);
  const restricted = parseDetails('', 'MAC: 02:00:00:00:00:00', 'Permission denied', 'Service unavailable');
  assert.equal(restricted.wifiMac, '');
  assert.equal(restricted.factoryWifiMac, '');
  assert.deepEqual(restricted.imeis, []);
});
