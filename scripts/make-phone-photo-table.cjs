#!/usr/bin/env node
'use strict';

// The maker of the table of pictures of phones.
//
// The app shows a phone with a picture of itself, and the picture is looked
// for on the internet when the phone is connected. This script does that
// search once, ahead of time, for every name in the catalogue of the phones
// that comes with the app, and writes down what it found.
//
// What is written down is not the picture but where the picture is and what
// its licence is. The app fetches the picture when the phone is connected
// and keeps it, so the picture is there the second time even without a
// network.
//
// Only pictures whose licence allows them to be shown are put in the table.
// The check is the same one the app makes, so a picture that is in the table
// is a picture the app may show, with the credit it has to show.
//
// The table is packed with the same kind of packing the catalogue of the
// names uses, so it comes with the app at a small size.
//
//   node scripts/make-phone-photo-table.cjs --limit 200
//
// The options:
//
//   --limit N     how many names to look at (the whole list is 37 000, and
//                 each name is two requests, so a full run takes hours and
//                 is kind to the server)
//   --resume      keep what is already in the table and only look at the
//                 names that are not in it yet
//   --workers N   how many names to look for at a time (the default is four)
//   --out FILE    where to write the packed table

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const { readCatalog } = require('../src/model-database.cjs');
const { bundled } = require('../src/catalog-resource.cjs');
const { findPhoto, tight } = require('../src/photo-search.cjs');

const root = path.resolve(__dirname, '..');

// The pause between two requests.
//
// The server is a free one and it is run by people, so the requests are made
// slowly and never in a burst. A third of a second is gentle enough and
// still gets through a few thousand names an hour.
const pause = 350;

// How long one name may take.
//
// A name that is looked for costs up to four requests, so a name that is
// slow can cost a minute. The cap is here so that one bad name cannot hold
// the run up: the name is left out and the run moves on.
const nameLimit = 90_000;

// The function that asks the server.
//
// The server answers with a page of the list of files, and the module that
// does the search asks for exactly what it needs. The request carries the
// name of the app, because the server is run by people and a request that
// says who is asking is one that is answered.
async function ask(address) {
  return fetch(address, {
    headers: { 'User-Agent': 'OmniCast device catalog (+https://github.com/sabbirimon/OmniCast)' },
    signal: AbortSignal.timeout(20_000),
  });
}

// The makers whose phones people actually plug in.
//
// The list of the names holds thirty-seven thousand names, and most of them
// belong to phones that were made for one market and never left it. A
// picture of those is of no use to anybody, and looking for them would take
// days and be a burden on the server.
//
// So the names are looked for in the order of how likely the phone is to be
// on a desk: the makers people buy from first, then the rest.
//
// The order is the order the makers are written in here, and it is only a
// guess. The point of it is to reach the phones that matter in an hour
// rather than in a week.
const makersFirst = [
  'Samsung', 'Xiaomi', 'Redmi', 'POCO', 'Google', 'OnePlus', 'OPPO', 'realme',
  'vivo', 'iQOO', 'Honor', 'Huawei', 'Motorola', 'moto', 'Sony', 'Xperia',
  'ASUS', 'ROG', 'Lenovo', 'ZTE', 'nubia', 'Nothing', 'TECNO', 'Infinix',
  'itel', 'Nokia', 'HMD', 'Sharp', 'AQUOS', 'Kyocera', 'Fairphone', 'TCL',
  'Alcatel', 'Blackview', 'Umidigi', 'Meizu', 'Sony Ericsson', 'Nubia',
];

// How early the name of a phone is looked for.
//
// A maker that is written first in the list is looked for first.
function rankOf(brand) {
  const clean = String(brand || '').trim().toLowerCase();
  for (let index = 0; index < makersFirst.length; index += 1) {
    if (clean === makersFirst[index].toLowerCase()) return index;
  }
  return makersFirst.length;
}

// The names of the phones that come with the app.
//
// The list of the names has one row per phone of every maker and every
// country, so the same name is seen many times. Only the distinct names are
// kept, and they are kept with the maker they belong to, because the maker
// is part of the name of the file on Commons.
//
// The names are ordered by how likely the phone is to be on a desk, so that
// the ones that matter are found first.
function names() {
  const raw = bundled();
  if (!raw) throw new Error('The list of the names of the phones is not there.');
  const index = readCatalog(raw);
  const seen = new Map();
  for (const [model, rows] of index) {
    for (const row of rows) {
      if (!row.title) continue;
      const key = tight(row.title);
      if (!key || seen.has(key)) continue;
      seen.set(key, { title: row.title, brand: row.brand || '', model, rank: rankOf(row.brand) });
    }
  }
  return [...seen.values()].sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
}

function options(argv) {
  const out = { limit: 0, resume: false, workers: 4, out: path.join(root, 'assets', 'phone-photos.json.gz') };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--limit') out.limit = Number(argv[++index]) || 0;
    else if (arg === '--resume') out.resume = true;
    else if (arg === '--workers') out.workers = Number(argv[++index]) || 4;
    else if (arg === '--out') out.out = path.resolve(argv[++index]);
  }
  return out;
}

async function main() {
  const settings = options(process.argv.slice(2));
  const wanted = names();
  console.log('the names of the phones:', wanted.length);

  // The table that is already there is kept when the script is run again, so
  // a long run can be stopped and started without losing what it found.
  let table = {};
  if (settings.resume && fs.existsSync(settings.out)) {
    try {
      table = JSON.parse(zlib.gunzipSync(fs.readFileSync(settings.out)).toString('utf8'));
      console.log('the table that is already there:', Object.keys(table).length, 'names');
    } catch { table = {}; }
  }

  const pending = wanted.filter((entry) => !table[tight(entry.title)]);
  const list = settings.limit ? pending.slice(0, settings.limit) : pending;
  console.log('the names to look at:', list.length);

  // The table is written every so often, so that a run that is stopped
  // keeps what it found. A run of a day is not thrown away because the
  // machine was closed.
  const write = () => {
    const plain = {};
    for (const entry of wanted) {
      const photo = table[tight(entry.title)];
      if (photo) plain[entry.title] = photo;
    }
    const packed = zlib.gzipSync(Buffer.from(JSON.stringify(plain), 'utf8'), { level: 9 });
    fs.mkdirSync(path.dirname(settings.out), { recursive: true });
    fs.writeFileSync(settings.out, packed);
    return { count: Object.keys(plain).length, size: packed.length };
  };

  let found = 0;
  let missed = 0;
  let done = 0;

  // The look for one name, with a cap on the time it may take.
  //
  // The cap is what keeps one bad name from holding the run up. A name that
  // takes too long is left out and the run moves on; it can be looked for
  // again later.
  const look = async (entry) => {
    let timer;
    const guard = new Promise((done) => { timer = setTimeout(() => done(undefined), nameLimit); });
    try {
      return await Promise.race([
        findPhoto(ask, entry.title, entry.brand, { pause }),
        guard,
      ]);
    } catch (error) {
      console.log('  the server said no:', entry.title, '-', error.message);
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  };

  // The names are looked for by a few workers at a time.
  //
  // The server is run by people, so there are only a few of them and each
  // one waits between two requests. That still gets through the list many
  // times faster than one name at a time.
  const workers = Math.max(1, Math.min(settings.workers, 6));
  let next = 0;

  const worker = async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= list.length) return;
      const entry = list[index];
      const photo = await look(entry);
      if (photo) {
        table[tight(entry.title)] = photo;
        found += 1;
      } else {
        missed += 1;
      }
      done += 1;
      if (done % 25 === 0 || done === list.length) {
        console.log('  ' + done + '/' + list.length + '  found ' + found + '  missed ' + missed);
      }
      // The table is written every so often, so that a run that is stopped
      // keeps what it found.
      if (done % 200 === 0) {
        const saved = write();
        console.log('  saved: ' + saved.count + ' names, ' + (saved.size / 1024).toFixed(0) + ' KB');
      }
    }
  };

  await Promise.all(Array.from({ length: workers }, () => worker()));

  // The table is written with the names as they are written, so that it can
  // be read and checked by a person.
  const saved = write();
  console.log('the table:', saved.count, 'names,', (saved.size / 1024).toFixed(0), 'KB packed');
  console.log('written to:', settings.out);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
