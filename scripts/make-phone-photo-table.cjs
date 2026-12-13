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
const { findPhoto, nameRank, showableName, tight } = require('../src/photo-search.cjs');
const { aboutThePhone, categoriesOf } = require('../src/photo-categories.cjs');

const root = path.resolve(__dirname, '..');

// Whether the credit of a picture is one the app may show.
//
// A credit is sound when it names the licence, when the licence is one that
// allows the picture to be shown, and when the address of the licence is one
// the app can open. The address has to be https, because the app only opens a
// licence over https, and Commons gives the address sometimes with http.
//
// @param {object} photo the row of the table
// @return {boolean} true when the credit may be shown
function creditIsSound(photo) {
  if (!photo || !photo.file || !photo.license) return false;
  if (!/^(?:Public domain|CC0|CC BY(?:-SA)? [\d.]+)/i.test(photo.license)) return false;
  if (/^CC BY/i.test(photo.license)) {
    if (!photo.author) return false;
    if (!/^https:\/\/creativecommons\.org\//i.test(photo.licenseUrl || '')) return false;
  }
  return true;
}

// The mark that says what a file is.
//
// The name of the file in the table is the name without the mark, because
// that is the name a person reads. The server, on the other hand, answers
// "missing" for a title that does not carry the mark, so the mark has to
// be put back when the file is asked for by its title.
//
// The mark is taken from the address of the page of the file, which is the
// one place the true mark is written down.
//
// @param {object} photo the row of the table
// @return {string} the mark, with the dot, or nothing
function extensionOf(photo) {
  const source = String((photo || {}).source || '');
  const match = source.match(/\.([a-z0-9]+)$/i);
  return match ? '.' + match[1] : '';
}

// The pause between two requests.
//
// The server is a free one and it is run by people, so the requests are made
// slowly and never in a burst. A quarter of a second between two requests
// gets through about four names a minute, and it is gentle enough.
//
// The pause is between *every* two requests, whatever the number of workers
// is. The first run of this script asked the server five names at a time
// with a pause inside each name, and the server answered with "429 Too Many
// Requests" after a few thousand names, and then with nothing at all. The
// pause has to be a rule of the whole run and not of each name.
//
// The quarter of a second was measured, not guessed. A run of a hundred
// requests at this pace, and another at half and a third of it, were all
// answered without a single refusal; the server only said "429" when
// several requests arrived at the very same moment. So the rule is a rate,
// not a burst.
const pause = 250;

// How long one name may take.
//
// A name that is looked for costs up to four requests, so a name that is
// slow can cost a minute. The cap is here so that one bad name cannot hold
// the run up: the name is left out and the run moves on.
const nameLimit = 120_000;

// The gate that lets one request at a time through.
//
// Every request of the run waits here, so the number of workers does not
// change how fast the server is asked. The gate is the whole of the
// politeness of this script towards a server that is run by volunteers.
let gate = Promise.resolve();

// Let the requests through one at a time, with a pause between them.
function through() {
  const wait = gate.then(() => new Promise((done) => setTimeout(done, pause)));
  // The gate is the new wait, so that the next request waits for this one.
  gate = wait.catch(() => {});
  return wait;
}

// How long to wait when the server says there were too many requests.
//
// The server tells us to wait, and the wait grows each time it says so. A
// run that is told to wait stops asking and waits, and then starts again
// more carefully. A server that is run by volunteers is not to be pushed.
let throttled = 0;

// The function that asks the server.
//
// The server answers with a page of the list of files, and the module that
// does the search asks for exactly what it needs. The request carries the
// name of the app, because the server is run by people and a request that
// says who is asking is one that is answered.
async function ask(address) {
  await through();
  const response = await fetch(address, {
    headers: { 'User-Agent': 'OmniCast device catalog (+https://github.com/sabbirimon/OmniCast)' },
    signal: AbortSignal.timeout(20_000),
  });
  // The server says "429" when it has been asked too much. The run waits
  // and asks again, more carefully.
  if (response.status === 429) {
    throttled += 1;
    const wait = Math.min(60_000, 2000 * throttled);
    console.log('  the server says there were too many requests; waiting ' + (wait / 1000) + ' s');
    await new Promise((done) => setTimeout(done, wait));
    throw new Error('The picture server asked for a slower pace.');
  }
  // A request that is answered is a sign that the pace is right again.
  throttled = 0;
  return response;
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
  const out = {
    limit: 0,
    resume: false,
    workers: 4,
    out: path.join(root, 'assets', 'phone-photos.json.gz'),
    looked: path.join(root, 'assets', 'phone-photos-looked.json'),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--limit') out.limit = Number(argv[++index]) || 0;
    else if (arg === '--resume') out.resume = true;
    else if (arg === '--workers') out.workers = Number(argv[++index]) || 4;
    else if (arg === '--out') out.out = path.resolve(argv[++index]);
    else if (arg === '--looked') out.looked = path.resolve(argv[++index]);
  }
  return out;
}

async function main() {
  const settings = options(process.argv.slice(2));
  const wanted = names();
  console.log('the names of the phones:', wanted.length);

  // The table that is already there is kept when the script is run again, so
  // a long run can be stopped and started without losing what it found.
  //
  // The table on the disk is keyed by the name of the phone as the catalogue
  // writes it, and it is read back into that same key. It used to be read
  // back into the tight form of the name, which is a different key, so a
  // run that was stopped and started again did not know what it had already
  // found and looked for every name a second time.
  //
  // The names that were looked for and found nothing are written down too,
  // in a file of their own. The server refusing to answer is not the same
  // thing as there being no picture, and so those names are kept apart from
  // the ones that were really looked for.
  let table = {};
  let looked = {};
  if (settings.resume && fs.existsSync(settings.out)) {
    try {
      const plain = JSON.parse(zlib.gunzipSync(fs.readFileSync(settings.out)).toString('utf8'));
      for (const [name, photo] of Object.entries(plain)) table[tight(name)] = photo;
      console.log('the table that is already there:', Object.keys(table).length, 'names');
    } catch { table = {}; }
  }
  if (settings.resume && fs.existsSync(settings.looked)) {
    try {
      looked = JSON.parse(fs.readFileSync(settings.looked, 'utf8'));
      console.log('the names that were looked for and had no picture:',
        Object.keys(looked).length, 'names');
    } catch { looked = {}; }
  }

  // The names that are already in the table are looked at once more, and the
  // ones that no longer pass the rules are dropped and looked for again.
  //
  // The rules are tightened from time to time, and a table that was built
  // before the tightening holds pictures that the new rules refuse. Without
  // this step those pictures would stay in the table for ever, because a
  // name that is in the table is not looked for again.
  //
  // The categories of the file are asked for as well, because the rule that
  // reads them is a rule that was tightened too. A file that is of something
  // else — of a person, of a landscape, of a painting — is dropped and
  // looked for again, and the name is then written down as one that has no
  // picture, so that a later run does not find the same picture again.
  let dropped = 0;
  let droppedByCategories = 0;
  for (const entry of wanted) {
    const photo = table[tight(entry.title)];
    if (!photo) continue;
    if (showableName(photo.file || '') && nameRank(photo.file || '', entry.title, entry.brand) < 9
      && creditIsSound(photo)) {
      // The categories are asked for only when the rest of the rules pass,
      // so that a file that is refused for its name is not asked for twice.
      const categories = await categoriesOf(ask, 'File:' + photo.file + extensionOf(photo));
      if (aboutThePhone(photo.file, entry.title, categories)) {
        // The categories travel with the row, so that the check can prove
        // that the rule still holds without asking the server for anything.
        table[tight(entry.title)] = { ...photo, categories };
        continue;
      }
      droppedByCategories += 1;
    }
    delete table[tight(entry.title)];
    dropped += 1;
  }
  if (dropped) console.log('dropped, because the rules now refuse them:', dropped);
  if (droppedByCategories) {
    console.log('of which the categories say the picture is of something else:', droppedByCategories);
  }

  // The names that are left are the ones that are not in the table yet and
  // that were not looked for before either.
  //
  // A name that was looked for and that had no picture is not looked for a
  // second time: the answer of the server does not change, and asking again
  // for thirty-six thousand names is a burden on a server that is run by
  // people. A name the server refused is looked for again, because that name
  // was never really asked about.
  const pending = wanted.filter((entry) => !table[tight(entry.title)] && !looked[tight(entry.title)]);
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
    // The names that were looked for and that had no picture are written
    // down as well, so that a later run does not ask about them again.
    fs.writeFileSync(settings.looked, JSON.stringify(looked, null, 0));
    return { count: Object.keys(plain).length, size: packed.length };
  };

  let found = 0;
  let missed = 0;
  let refused = 0;
  let refusedPicture = 0;
  let done = 0;

  // The look for one name, with a cap on the time it may take.
  //
  // The cap is what keeps one bad name from holding the run up. A name that
  // takes too long is left out and the run moves on; it can be looked for
  // again later.
  //
  // The answer says whether the name was looked for or not, because a name
  // the server would not answer for is not a name without a picture. It is
  // looked for again in a later run.
  //
  // A picture that is found is not put in the table straight away. The
  // categories of the file are asked for, and the categories say what the
  // picture is of: a photograph of a person, of a landscape, of a painting,
  // is not a photograph of the phone, whatever the name of the file says.
  // The picture is refused and the name is looked for again, and the answer
  // is that there is no picture of this phone — the file that was found is
  // not one.
  const look = async (entry) => {
    let timer;
    const guard = new Promise((done) => { timer = setTimeout(() => done(undefined), nameLimit); });
    try {
      // The pause between two requests is the gate in `ask`, and it is the
      // only pause: a second pause here would slow the run down twice over.
      //
      // Only the first query is asked. The search has three more queries
      // for a name: the name with the maker in front of it, and those two
      // with a space before the number. They were measured over two hundred
      // and thirty-six names of the catalogue and did not find a single
      // picture that the first query had not found, and every name that was
      // found at all was found by the first query. Asking them costs three
      // requests a name and buys nothing, and the run is a run over thirty-
      // seven thousand names, so the requests are the whole of its cost.
      const photo = await Promise.race([
        findPhoto(ask, entry.title, entry.brand, { pause: 0, queries: 1 }),
        guard,
      ]);
      if (!photo) return { photo: undefined, asked: true };
      // The categories of the file say what the picture is of. The title
      // has to be the exact title of the file, with the mark that says
      // what it is, or the server says the file is missing.
      const categories = await categoriesOf(ask, 'File:' + photo.file + extensionOf(photo));
      if (!aboutThePhone(photo.file, entry.title, categories)) {
        return { photo: undefined, asked: true, refused: photo.file };
      }
      // The categories travel with the row, so that the check can prove that
      // the rule still holds without asking the server for anything.
      return { photo: { ...photo, categories }, asked: true };
    } catch (error) {
      console.log('  the server said no:', entry.title, '-', error.message);
      return { photo: undefined, asked: false };
    } finally {
      clearTimeout(timer);
    }
  };

  // The names are looked for by a few workers at a time.
  //
  // The workers do not make the run faster on the server: every request of
  // the run waits at the same gate. What they do is hide the time a name
  // spends waiting for its turn, so that the run is not one request after
  // another but a little of many names at once.
  const workers = Math.max(1, Math.min(settings.workers, 6));
  let next = 0;

  const worker = async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= list.length) return;
      const entry = list[index];
      const answer = await look(entry);
      if (answer.photo) {
        table[tight(entry.title)] = answer.photo;
        delete looked[tight(entry.title)];
        found += 1;
      } else if (answer.asked) {
        // The name was looked for and the server had no picture of it, or
        // the picture it had was of something else. It is written down, so
        // that a later run does not ask about it again.
        if (answer.refused) refusedPicture += 1;
        looked[tight(entry.title)] = entry.title;
        missed += 1;
      } else {
        // The server would not answer for this name, so the name has not
        // been looked for yet. It is not a name without a picture, and it is
        // looked for again in a later run.
        refused += 1;
      }
      done += 1;
      if (done % 25 === 0 || done === list.length) {
        console.log('  ' + done + '/' + list.length + '  found ' + found + '  missed ' + missed
          + (refusedPicture ? '  not the phone ' + refusedPicture : '')
          + (refused ? '  refused ' + refused : ''));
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
  console.log('the names that were looked for and had no picture:',
    Object.keys(looked).length, 'names, written to:', settings.looked);
  if (refusedPicture) {
    console.log(refusedPicture + ' of them had a picture that the categories say is of something else.');
  }
  if (refused) {
    console.log(refused + ' names were not looked for, because the server would not answer.');
    console.log('They are not names without a picture. Run the script again with --resume to look for them.');
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
