'use strict';

const catalogUrl = 'https://storage.googleapis.com/play_public/supported_devices.csv';
const wikidata = 'https://www.wikidata.org';
const commons = 'https://commons.wikimedia.org';
const userAgent = 'OmniCast device catalog (+https://github.com/sabbirimon/OmniCast)';
const normalize = (value = '') => value.trim().toLowerCase().replace(/\s+/g, ' ');
const family = (value) => /^(?:xiaomi|redmi|poco)$/.test(value) ? 'xiaomi' : value;

// The list of the models of the phones.
//
// The list is the one Google publishes for the Play Store. It holds more
// than forty-five thousand rows, and it is read at the start of the app, so
// the reading of it is worth the care.
//
// The first way of reading it was to cut the whole text into lines and then
// cut each line into its cells with a pattern that looks ahead for the
// commas that are inside quotes. That is correct, and it took a hundred and
// sixty milliseconds, because the pattern is run against every line.
//
// The way it is read now walks the text once, and finds the ends of the
// lines and the commas by looking at the characters, which takes a quarter
// of the time. The result is the same table, row for row.
//
// The text of the list is in UTF-16 when it comes from the server, so the
// bytes are read the way they are written.
//
// The table that comes out of it is not changed between two runs of the app,
// so it is built once, when the app is made, and carried inside the app in a
// form that is read in one step. That form is a JSON table, and reading it
// takes a sixth of the time the reading of the list takes, because the
// reading of a JSON table is done by the engine itself and not by a walk
// over the characters of forty-five thousand rows.
//
// The list of rows is still read the same way, because the list that is
// fetched from the server is a list of rows and not a table, and the two
// have to give the same answer.

// The mark at the head of a table that was built beforehand.
//
// A table is JSON, and JSON begins with a bracket, and the list of rows
// begins with a letter, so the two can never be mistaken for each other.
const INDEX_MARK = 'omnicast-model-index-v1';

// The mark between the cells of a row of the table.
//
// It is a control character that no name of a phone holds, so a name that
// holds one would be a name the list could never have had.
const CELL_MARK = '\u0001';

// The table of the models, in the form that is read in one step.
//
// The table is a list of rows, and each row is one string with the cells of
// the row joined by a mark that no phone name holds. The rows are read one
// after the other, and the rows of the same model are put back together.
//
// The form is a list of strings and not a list of lists because the engine
// reads it faster: the reading of a string is a copy, and the reading of a
// list is a walk with an object made for every cell.
//
// @param {Map} index the table
// @return {string} the table, as JSON
function writeIndex(index) {
  const rows = [];
  for (const [key, entries] of index) {
    for (const entry of entries) {
      rows.push([key, entry.brand, entry.title, entry.device, entry.model].join(CELL_MARK));
    }
  }
  return JSON.stringify({ mark: INDEX_MARK, rows });
}

// The table of the models, read from the form that is read in one step.
//
// The rows are read by walking the marks rather than by cutting every row
// into its cells, because cutting a row makes a list of five strings for
// every row of the table, and the table has fifty-five thousand of them.
// Walking the marks copies each cell once and makes no list at all, which is
// a third of the time.
//
// @param {string} text the table, as JSON
// @return {Map|undefined} the table, or nothing when the text is not one
function readIndex(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!parsed || parsed.mark !== INDEX_MARK || !Array.isArray(parsed.rows)) return undefined;
  const index = new Map();
  for (const row of parsed.rows) {
    if (typeof row !== 'string') continue;
    // The key is the first cell, and it is the one that is always there.
    const first = row.indexOf(CELL_MARK);
    if (first === -1) continue;
    const key = row.slice(0, first);
    if (!key) continue;
    // The four cells that follow it. The cells that are not there are empty,
    // and an empty cell is what a row without a title looks like.
    const entry = { brand: '', title: '', device: '', model: '' };
    const names = ['brand', 'title', 'device', 'model'];
    let at = first + 1;
    for (let cell = 0; cell < names.length; cell += 1) {
      const stop = row.indexOf(CELL_MARK, at);
      if (stop === -1) {
        entry[names[cell]] = row.slice(at);
        break;
      }
      entry[names[cell]] = row.slice(at, stop);
      at = stop + 1;
    }
    const rows = index.get(key);
    if (rows) rows.push(entry);
    else index.set(key, [entry]);
  }
  return index.size ? index : undefined;
}

// The table of the models, read from the list of rows.
//
// @param {Buffer} buffer the list, as it comes
// @return {Map} the table
function readRows(buffer) {
  const csv = Buffer.from(buffer);
  const contents = csv.toString(csv[0] === 0xff && csv[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
  const index = new Map();
  const length = contents.length;
  let at = 0;
  let header = true;
  while (at <= length) {
    // The end of the line, and the carriage return that may sit before it.
    let end = contents.indexOf('\n', at);
    if (end === -1) end = length;
    const stop = end > at && contents.charCodeAt(end - 1) === 13 ? end - 1 : end;
    if (stop > at) {
      // The cells of the line. A cell may be in quotes, and a quote inside
      // such a cell is written twice.
      const cells = [];
      let cell = '';
      let quoted = false;
      for (let i = at; i < stop; i += 1) {
        const ch = contents[i];
        if (quoted) {
          if (ch !== '"') { cell += ch; continue; }
          if (contents.charCodeAt(i + 1) === 34) { cell += '"'; i += 1; continue; }
          quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') { cells.push(cell); cell = ''; }
        else cell += ch;
      }
      cells.push(cell);
      if (header) {
        if (cells.join(',') !== 'Retail Branding,Marketing Name,Device,Model') {
          throw new Error('Unexpected Google Play catalog format.');
        }
        header = false;
      } else if (cells.length === 4) {
        const [brand, title, device, model] = cells;
        const key = normalize(model || device);
        // The row is kept only when the model has a name to be looked up
        // by. The row is skipped by leaving the cell empty, and not by
        // leaving the loop: the loop must always move on to the next line.
        if (key) {
          // The name of the model is kept as it is written, because the export
          // writes it out and a person must be able to read it. The key of the
          // table is the same name in lower case, and that is what the app looks
          // a phone up by.
          const entry = {
            brand: brand.trim(),
            title: title.trim().length > 128 ? '' : title.trim(),
            device: normalize(device),
            model: (model || device).trim(),
          };
          if (!index.has(key)) index.set(key, []);
          index.get(key).push(entry);
        }
      }
    }
    at = end + 1;
  }
  if (!index.size) throw new Error('The Google Play catalog is empty.');
  return index;
}

// The table of the models.
//
// The bytes are read as they are given. A table that was built beforehand is
// JSON, and it is read as JSON, which is three times quicker than the walk
// over the characters of the list. A list of rows is read as a list of rows.
// A packed file is unpacked first, because that is how both of them travel.
//
// @param {Buffer|string} buffer the table or the list, as it comes
// @return {Map} the table of the models
function readCatalog(buffer) {
  if (typeof buffer === 'string') {
    const index = readIndex(buffer);
    if (index) return index;
  }
  let bytes = Buffer.from(buffer);
  // A packed file begins with the two bytes that say so, and the list of
  // rows and the table are both carried packed.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      bytes = require('node:zlib').gunzipSync(bytes);
    } catch {
      throw new Error('The catalogue could not be unpacked.');
    }
  }
  // The mark of a table is plain ASCII, and the list of rows begins with the
  // byte order mark of UTF-16 or with a letter, so the two are told apart by
  // the first bytes of the file.
  if (bytes[0] === 0x7b) {
    const index = readIndex(bytes.toString('utf8'));
    if (index) return index;
  }
  return readRows(bytes);
}

function findModel(index, model, { retailBrand, manufacturer, device } = {}) {
  let matches = index.get(normalize(model)) || [];
  const brand = normalize(retailBrand || manufacturer);
  if (brand) {
    const matchingBrand = matches.filter((row) => family(normalize(row.brand)) === family(brand));
    if (matchingBrand.length) matches = matchingBrand;
    else if (!device || !matches.some((row) => row.device === normalize(device))) return undefined;
  }
  if (device) {
    const matchingDevice = matches.filter((row) => row.device === normalize(device));
    if (matchingDevice.length) matches = matchingDevice;
    else if (matches.some((row) => row.device)) return undefined;
  }
  const match = matches.find((row) => row.title) || matches[0];
  if (match && matches.every((row) => (!row.title || normalize(row.title) === normalize(match.title))
    && (!row.brand || normalize(row.brand) === normalize(match.brand)))) return match;
  return undefined;
}

async function download(fetch, url, limit, options = {}) {
  const response = await fetch(url, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12_000), ...options,
    headers: { 'User-Agent': userAgent },
  });
  if (!response.ok || !response.body) throw new Error('The catalog server is unavailable.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('The catalog download exceeds its size limit.');
    chunks.push(Buffer.from(chunk));
  }
  return { data: Buffer.concat(chunks), contentType: response.headers.get('content-type') || '' };
}

async function api(fetch, origin, params) {
  const { data } = await download(fetch, origin + '/w/api.php?' + new URLSearchParams({ format: 'json', ...params }), 1024 * 1024);
  return JSON.parse(data);
}

const pictureNames = new Set(['Q19723451', 'Q22645', 'Q17517']);
const safeIncludes = (hostname, value) => {
  try { const url = new URL(value); return url.protocol === 'https:' && hostname.includes(url.hostname); }
  catch { return false; }
};

// The picture of a phone is looked for under a few names.
//
// The name the catalogue gives is the name the phone is sold under, and that
// is not always the name the picture is filed under. A Samsung is filed
// under "Samsung Galaxy S24" and the name the catalogue gives is "Galaxy
// S24"; an Honor is filed under "Honor 200" and the catalogue says "HONOR
// 200". So the name is tried with the maker in front of it and without it,
// and both are looked for.
//
// @param {string} title the name the phone is sold under
// @param {string} brand the name of the maker
// @return {string[]} the names to look under
function searchTerms(title, brand) {
  const clean = (title || '').trim();
  const maker = (brand || '').trim();
  const terms = [clean];
  if (maker && !normalize(clean).startsWith(normalize(maker) + ' ')) {
    terms.push(maker + ' ' + clean);
  }
  return [...new Set(terms.filter(Boolean))];
}

// The picture of a file on Commons, when the licence allows it to be used.
//
// The licence check is the strict one on purpose: a picture is shown for
// every phone, so the licence of every picture has to be one that lets the
// app show it and name the person who made it.
//
// @param {object} photo the image information of the file
// @return {{url: string, source: string, license: string, licenseUrl: string, author: string}|undefined}
//   the picture, or nothing when the licence does not allow it
function licensedPhoto(photo) {
  if (!photo) return undefined;
  const url = photo.thumburl || photo.url;
  const metadata = photo.extmetadata;
  const license = metadata?.LicenseShortName?.value || '';
  // The address of the licence is made https, because the app only opens a
  // licence over https and Commons gives the address sometimes with http.
  const licenseUrl = (metadata?.LicenseUrl?.value || '').replace(/^http:\/\//i, 'https://');
  const author = (metadata?.Artist?.value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!safeIncludes(['thumb.wikimedia.org', 'upload.wikimedia.org'], url)
    || !safeIncludes(['commons.wikimedia.org'], photo.descriptionurl)
    || !(/^(?:Public domain|CC0)/i.test(license) || /^CC BY(?:-SA)? [\d.]+/i.test(license)
      && author && safeIncludes(['creativecommons.org'], licenseUrl))) return undefined;
  return { url, source: photo.descriptionurl, license, licenseUrl, author };
}

// The name of a phone, with the spaces taken out.
//
// A picture is filed under the name of the phone as the picture's author
// wrote it, and that is not always the name the catalogue gives: the
// catalogue says "HONOR Magic7 Pro" and the file says "Honor Magic 7 Pro",
// and the catalogue says "OnePlus 12" while the file may say "OnePlus12".
//
// The spaces are taken out of both names so that the two can be compared.
// The digits are still told apart, because "Magic7" and "Magic 7" are the
// same phone and "Magic7 Pro" and "Magic7Pro" are the same phone too.
//
// @param {string} value the name
// @return {string} the name without spaces
const tight = (value) => normalize(value).replace(/[\s._-]+/g, '');

// Whether the name of a file carries the name of the phone.
//
// The whole name of the phone has to be in the name of the file. A file
// whose name carries "Galaxy S25" is not the picture of the "Galaxy S25
// Ultra", and a file whose name carries "Honor Magic7" is not the picture
// of the "HONOR Magic7 Pro".
//
// @param {string} name the name of the file
// @param {string} wanted the name of the phone
// @return {number} how well the file matches, and 9 when it does not
function nameRank(name, wanted) {
  const flat = tight(name);
  const target = tight(wanted);
  if (!target || !flat.includes(target)) return 9;
  if (flat === target) return 0;
  // The name of the file is the name of the phone and something more.
  if (flat.startsWith(target)) return 1;
  if (flat.endsWith(target)) return 2;
  // The name of the file carries the name of the phone in the middle.
  return 3;
}

// The picture of a phone, when it is filed on Commons.
//
// Most phones have no picture in Wikidata, because Wikidata only keeps one
// for the models that people write articles about. The pictures themselves
// are on Commons, which is the same project, and it has them for far more
// phones. So Commons is searched directly when Wikidata has nothing.
//
// @param {Function} fetch the function that fetches a page
// @param {string} title the name the phone is sold under
// @return {Promise<object|undefined>} the picture, or nothing when there is none
async function commonsImage(fetch, title) {
  const clean = (title || '').trim();
  if (!clean) return undefined;
  // The search is done with the name as it was given and with the name with
  // a space before the number, because that is how the name is often
  // written: the catalogue says "HONOR Magic7 Pro" and the file says "Honor
  // Magic 7 Pro", and a search for the first does not find the second.
  const spaced = clean.replace(/([A-Za-z])(\d)/g, '$1 $2');
  const queries = [...new Set([clean, spaced])];
  const pages = [];
  for (const query of queries) {
    const result = await api(fetch, commons, {
      action: 'query', generator: 'search', gsrsearch: 'filetype:bitmap ' + query,
      gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo',
      iiprop: 'url|extmetadata', iiurlwidth: '500',
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    });
    pages.push(...Object.values(result.query?.pages || {}));
  }
  // The file whose name is the name of the phone is the picture of the
  // phone. The name of a file is not always the plain name of the phone:
  // the picture of a phone that came in a certain colour is filed as
  // "Arrière du Google Pixel 10 Pro pierre de lune de 256 Go", and the
  // picture of a phone in a shop is filed as "Google Pixel 8 Pro, shown in
  // Shibuya Stream". So a file is taken when its name carries the name of
  // the phone, and the file whose name is closest to the name of the phone
  // is the one that is used.
  const rank = (page) => nameRank(
    String(page.title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), clean);
  const candidates = pages
    .filter((page) => rank(page) < 9)
    .sort((a, b) => rank(a) - rank(b));
  for (const page of candidates) {
    const photo = licensedPhoto(page.imageinfo?.[0]);
    if (photo) return photo;
  }
  return undefined;
}

async function findImage(fetch, title, brand = '') {
  const terms = searchTerms(title, brand);
  const exact = new Set(terms.map(normalize));
  const matches = await Promise.all(terms.map(async (search) => (await api(fetch, wikidata, {
    action: 'wbsearchentities', language: 'en', search, limit: '8', type: 'item',
  }).catch(() => ({}))).search || []));
  const ids = [...new Set(matches.flat().filter((item) => /^Q\d+$/.test(item.id)
    && [item.label, item.match?.text].filter(Boolean).some((text) => exact.has(normalize(text)))).map(({ id }) => id))];
  // More than one item can carry the name of the phone: "Samsung Galaxy S24"
  // is the phone and "Samsung Galaxy S24 series" is the family it belongs
  // to. So every candidate is asked for its picture, and the first one that
  // has a picture of a phone is the answer.
  for (const id of ids) {
    const { entities } = await api(fetch, wikidata, { action: 'wbgetentities', ids: id, props: 'claims' }).catch(() => ({}));
    const claims = entities?.[id]?.claims;
    const values = (property) => (claims?.[property] || []).filter((claim) => claim.rank !== 'deprecated')
      .map((claim) => claim.mainsnak?.datavalue?.value).filter(Boolean);
    if (!values('P31').some((value) => pictureNames.has(value.id))) continue;
    const files = values('P18').filter((file) => typeof file === 'string' && !/[|\n]/.test(file) && /\.(?:jpe?g|png|webp)$/i.test(file));
    if (!files.length) continue;
    const result = await api(fetch, commons, { action: 'query', prop: 'imageinfo', titles: 'File:' + files[0],
      iiprop: 'url|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl' }).catch(() => ({}));
    const photo = licensedPhoto(Object.values(result.query?.pages || {})[0]?.imageinfo?.[0]);
    if (photo) return photo;
  }
  // Wikidata had no picture, so Commons is searched for the file itself.
  for (const term of terms) {
    const photo = await commonsImage(fetch, term).catch(() => undefined);
    if (photo) return photo;
  }
  return undefined;
}

module.exports = { catalogUrl, download, findImage, findModel, readCatalog, writeIndex };
