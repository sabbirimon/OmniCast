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
