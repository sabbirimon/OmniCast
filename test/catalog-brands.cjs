'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { logo, profile } = require('../src/catalog.cjs');

// Android reports the maker of a phone in two properties that do not always
// carry the same name. The manufacturer is the company that made the phone,
// and the brand is the name it is sold under, which is sometimes a different
// name altogether: a Xiaomi phone is sold as "Redmi" or "POCO", an OPPO phone
// as "realme", and a Sharp phone carries the code "SG" as its brand.
//
// The logo of a phone has to follow the phone, so the name that is sold is the
// one that decides the logo, and the logo of the company is only used when
// the sold name has no logo of its own.
const phones = [
  { model: 'A202SH', manufacturer: 'SHARP', brand: 'SG', logo: '/sharp-mark.png' },
  { model: 'SH-52C', manufacturer: 'Sharp', brand: 'Sharp', logo: '/sharp-mark.png' },
  { model: 'SM-A207F', manufacturer: 'samsung', brand: 'samsung', logo: '/brands/samsung.png' },
  { model: 'SM-S921B', manufacturer: 'samsung', brand: 'samsung', logo: '/brands/samsung.png' },
  { model: 'Pixel 8', manufacturer: 'Google', brand: 'google', logo: '/brands/google.png' },
  { model: 'CPH2649', manufacturer: 'OnePlus', brand: 'OnePlus', logo: '/brands/oneplus.png' },
  { model: '2201116SG', manufacturer: 'Xiaomi', brand: 'Redmi', logo: '/brands/xiaomi.png' },
  { model: '2312DRA50C', manufacturer: 'Xiaomi', brand: 'POCO', logo: '/brands/xiaomi.png' },
  { model: 'V2312DA', manufacturer: 'vivo', brand: 'vivo', logo: '/brands/vivo.png' },
  { model: 'LE2120', manufacturer: 'Lenovo', brand: 'Lenovo', logo: '/brands/lenovo.png' },
  { model: 'CPH2451', manufacturer: 'OPPO', brand: 'OPPO', logo: '/brands/oppo.png' },
  { model: 'XT2301-1', manufacturer: 'Motorola', brand: 'motorola', logo: '/brands/motorola.png' },
  { model: 'ANE-LX1', manufacturer: 'HUAWEI', brand: 'HUAWEI', logo: '/brands/huawei.png' },
  { model: 'V2049A', manufacturer: 'vivo', brand: 'IQOO', logo: '/brands/vivo.png' },
  { model: '2201116SG', manufacturer: 'Xiaomi', brand: 'Redmi', logo: '/brands/xiaomi.png' },
];

test('the logo of a phone follows the name the phone is sold under', () => {
  for (const phone of phones) {
    const result = profile(phone.model, {
      manufacturer: phone.manufacturer,
      retailBrand: phone.brand,
      form: '',
    });
    assert.equal(logo(result.brand), phone.logo,
      phone.model + ' (' + phone.manufacturer + ' / ' + phone.brand + ') resolves to '
        + result.brand + ' with the logo ' + (logo(result.brand) || 'none'));
  }
});

test('a phone with no brand of its own keeps the logo of its maker', () => {
  const result = profile('A202SH', { manufacturer: 'SHARP', retailBrand: '', form: '' });
  assert.equal(result.brand, 'Sharp');
  assert.equal(logo(result.brand), '/sharp-mark.png');
});

test('a phone of a maker with no logo shows no logo rather than the wrong one', () => {
  const result = profile('TEST-001', { manufacturer: 'Acme', retailBrand: 'Acme', form: '' });
  assert.equal(result.brand, 'Acme');
  assert.equal(logo(result.brand), '');
});

test('a phone whose sold name has no mark wears the mark of its maker', () => {
  // A phone sold under a name that has no logo of its own still belongs to
  // its maker, and the maker's mark is the one that is shown.
  assert.equal(logo('Redmi', 'Xiaomi'), '/brands/xiaomi.png');
  assert.equal(logo('POCO', 'Xiaomi'), '/brands/xiaomi.png');
  assert.equal(logo('realme', 'OPPO'), '/brands/oppo.png');
  assert.equal(logo('IQOO', 'vivo'), '/brands/vivo.png');
});

test('a phone whose sold name has no mark and whose maker has none shows no mark', () => {
  assert.equal(logo('Acme', 'Acme'), '');
  assert.equal(logo('', 'Acme'), '');
  // A sold name that names a known maker is resolved to that maker, so it
  // has a mark of its own even when the maker string is something else.
  assert.equal(logo('Redmi', 'Acme'), '/brands/xiaomi.png');
});
