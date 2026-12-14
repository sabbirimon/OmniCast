'use strict';

// The search for the picture of a phone on Wikimedia Commons.
//
// The app looks for the picture of a phone on the internet when the phone
// is connected. This module is that search, kept apart from the rest of the
// app so that the same search can be run ahead of time, over every phone in
// the catalogue, and the result written down.
//
// The rules of the search are the strict ones:
//
//   - the whole name of the phone has to be in the name of the file, so that
//     "Galaxy S25" is never the picture of the "Galaxy S25 Ultra";
//   - the file must not carry a longer name of another phone, so that the
//     plain S24 is not given the picture of the S24 Ultra;
//   - a name that cannot be told from the rest of the world on its own — a
//     name that is short, or a name that carries no number — needs the
//     maker in front of it, so that the phone called "G2" is not given the
//     picture of a locomotive;
//   - the file has to be a photograph of a phone, and not a logo, a
//     diagram, a video frame, or a picture of a row of phones;
//   - the categories the file is filed under have to say the picture is of
//     a phone, and not of a person, a landscape or a painting;
//   - the licence has to be one that lets the app show the picture and name
//     the person who made it.
//
// A picture that fails any of these is not used, and the app falls back to
// the next place it looks.

const { aboutThePhone, categoriesOf } = require('./photo-categories.cjs');

const commons = 'https://commons.wikimedia.org';
const userAgent = 'OmniCast device catalog (+https://github.com/sabbirimon/OmniCast)';

// The name of a phone, with the spaces taken out.
//
// The spaces are taken out of both names so that the two can be compared.
// The digits are still told apart, because "Magic7" and "Magic 7" are the
// same phone and "Magic7 Pro" and "Magic7Pro" are the same phone too.
const tight = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s._-]+/g, '');

// The name of a file, without the mark that says it is a file.
const fileName = (title) => String(title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, '');

// The host of an address, or nothing when the address is not one.
const host = (value) => {
  try { return new URL(value).hostname; }
  catch { return ''; }
};

// The picture of a file on Commons, when the licence allows it to be used.
//
// The licence check is the strict one on purpose: a picture is shown for
// every phone, so the licence of every picture has to be one that lets the
// app show it and name the person who made it.
//
// @param {object} photo the image information of the file
// @return {object|undefined} the picture, or nothing when the licence does
//   not allow it
function licensedPhoto(photo) {
  if (!photo) return undefined;
  const url = photo.thumburl || photo.url;
  const metadata = photo.extmetadata || {};
  const license = metadata.LicenseShortName?.value || '';
  // The address of the licence is written down as it comes, and Commons gives
  // it sometimes with http and sometimes with https. The app only opens a
  // licence over https, so an http address would leave the credit with no
  // link at all. The address is made https here, once, so that every place
  // that shows the credit has one that works.
  const licenseUrl = (metadata.LicenseUrl?.value || '').replace(/^http:\/\//i, 'https://');
  const author = (metadata.Artist?.value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!['thumb.wikimedia.org', 'upload.wikimedia.org'].includes(host(url))) return undefined;
  if (host(photo.descriptionurl) !== 'commons.wikimedia.org') return undefined;
  if (!/^(?:Public domain|CC0)/i.test(license)
    && !/^CC BY(?:-SA)? [\d.]+/i.test(license)) return undefined;
  if (/^CC BY/i.test(license) && (!author || host(licenseUrl) !== 'creativecommons.org')) return undefined;
  return {
    url,
    source: photo.descriptionurl,
    license,
    licenseUrl,
    author: author.slice(0, 200),
  };
}

// The shortest name that can stand for a phone on its own.
//
// The catalogue holds the names of cheap phones, and some of them are a
// letter and a number: "D", "G2", "M01", "A103", "IN265". A name like that is
// inside the name of almost every file on Commons, so a search for it turns
// up a bridge, a locomotive or a letter of the alphabet. The name of such a
// phone cannot be looked for on its own: it needs the maker in front of it,
// and even then the picture has to be about that maker's phone.
//
// A name of six letters or more is distinctive enough to be looked for on
// its own. "Pixel 8", "Galaxy S24" and "Redmi Note 13" are names that no
// other thing on the server is called.
const shortestName = 6;

// The names that are nothing but digits.
//
// The catalogue holds rows whose name is a bare number: "102017" of
// Wishtel, "666770" of Bergstrom, "100071486" of onn. These are not names at
// all — they are the numbers the catalogue gives a device, and they are the
// numbers of many other things on Commons. A search for "666770" found a
// photograph of a windmill in Wilton, "102017" found a video effect, and
// "100071486" found a photograph of a basketball game.
//
// The maker does not save them either: the maker of such a row is a bare
// code as well ("onn."), so there is no file on the server that carries both
// the maker and the number. A name of nothing but digits is therefore never
// looked for, and the phone is shown without a picture.
//
// A name that carries a digit and a word — "5-Inches", "50 Platinum" — is a
// name, and is looked for as one.
const onlyDigits = /^[0-9]+$/;

// The names of the series of cameras.
//
// A camera is named after its series: Sony calls its cameras "Alpha", Canon
// calls its cameras "Rebel" and "EOS", and Nikon calls them "D". The
// catalogue has phones of the same names — "Alpha 200" is a phone of
// Starlight and "Rebel 3" is a phone of LGE — so a file whose name carries
// one of these words is a photograph of a camera, and not of the phone.
//
// The words are looked for as whole words, and only in a name of one or two
// words: "Alpha" in "Alpha 200" is the series of a camera, and "Alpha" in
// "Alphasmart" is nothing at all.
const cameraSeries = /\b(?:alpha|rebel|eos|slr|ilce|dslr)\b/i;

// The makers of cameras.
//
// The makers in this list are makers of cameras and are not makers of
// phones, so a file that carries one of them in front of the name of a
// phone is a photograph of a camera. "Canon" is here, and "Sony" is not:
// Sony makes phones as well, and a file with "Sony" in it may very well be
// a photograph of a Sony phone.
const makersOfThings = new Set([
  'canon', 'nikon', 'fujifilm', 'fuji', 'olympus', 'pentax', 'ricoh',
  'leica', 'zeiss', 'hasselblad', 'gopro',
]);

// The maker of cameras that the name of a file carries, if it carries one.
//
// The file of a camera is filed under the name of the camera, and the name
// of the camera is often the name of a phone as well: "Alpha 200" is a Sony
// camera and a Starlight phone, and "Rebel 3" is an LGE phone and a Canon
// camera. The maker in front of the name is what tells the two apart.
//
// The name of the maker is returned as it is written, in small letters, so
// that it can be compared with the maker of the phone.
//
// @param {string} name the name of the file
// @return {string} the maker of the camera, or nothing
function makerOfCamera(name) {
  const words = String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (const word of words) {
    if (makersOfThings.has(word)) return word;
  }
  return '';
}

// The words that tell two models of the same family apart.
//
// A maker puts the word at the end of the name: "Galaxy S24 Ultra", "Redmi
// Note 13 Pro", "Galaxy A03 Core", "iPhone 15 Pro Max". When the name of the
// file carries one of these words after the name of the phone, the file is
// about another model and not about this one.
const modelWord = /(?:ultra|pro|max|plus|mini|lite|todo|neo|gt|ti|5g|4g|3g|se|prime|rs|edition|dual|active|extend|advanced|base|standard|core|edge|feather|air|play|go|color|flip|fold|cover|view|fe|fea)/;

// The year a phone was made, which makers put in the name of the
// photograph: "Samsung Galaxy A05 2024".
const madeIn = /(?:19|20)\d\d?$/;

// How well the name of a file carries the name of the phone.
//
// The whole name of the phone has to be in the name of the file. A file
// whose name carries "Galaxy S25" is not the picture of the "Galaxy S25
// Ultra", and a file whose name carries "OnePlus 12" is not the picture of
// the "OnePlus 12" when the file is about a different phone.
//
// The name of the file must also not carry a *longer* name of a phone. The
// file "Samsung Galaxy S24 Ultra" holds the picture of the Ultra, and the
// phone here is the plain S24, so the file is refused. Without this rule
// the plain phone would wear the picture of the bigger one, because the
// name of the bigger one carries the name of the plain one.
//
// And when the name of the phone is short, it has to be a large part of the
// name of the file. A file called "A103 südlich der Friedenauer Brücke
// 20141001 1" carries "A103" at its start, but it is a photograph of a
// bridge and not of the phone, so it is refused.
//
// A name that is long enough stands on its own: the file "Samsung Galaxy
// S24" is the picture of the "Galaxy S24", and the maker in front of it is
// not counted against the phone.
//
// @param {string} name the name of the file
// @param {string} wanted the name of the phone
// @param {string} brand the name of the maker
// @return {number} how well the file matches, and 9 when it does not
function nameRank(name, wanted, brand = '') {
  const flat = tight(name);
  const target = tight(wanted);
  if (!target || !flat.includes(target)) return 9;
  // A name of nothing but digits is the number of a device and not a name,
  // and the number is the number of many other things on the server. It is
  // never the picture of the phone.
  if (onlyDigits.test(target)) return 9;
  // The file names a maker of cameras, and the phone is not of that maker.
  // The file "Canon Rebel 3" is a photograph of a camera, and the
  // catalogue's "Rebel 3" is a phone of LGE. The name of the maker of the
  // phone has to be in the file when the file names a maker of cameras, and
  // the two are not the same here.
  const camera = makerOfCamera(name);
  if (camera && tight(brand) !== camera) return 9;
  // The name of the phone is the name of a series of cameras, and the file
  // does not name the maker of the phone. The file "Sony alpha 200" is a
  // photograph of a camera, and the catalogue's "Alpha 200" is a phone of
  // Starlight. The maker in front of the name is what tells the two apart,
  // and the maker of the phone has to be in the file.
  if (cameraSeries.test(String(wanted || '')) && !flat.includes(tight(brand))) return 9;
  if (flat === target) return 0;
  if (flat.includes(target, flat.indexOf(target) + target.length) || flat.split(target)[1]?.startsWith('+')) return 9;
  // The name of the phone must be a whole name and not the front of another
  // one. The file "Samsung Galaxy A50 screen" carries "Galaxy A50s" in the
  // middle of "A50 screen", but it is the file of the A50 and not of the
  // A50s, so it is refused.
  const at = flat.indexOf(target);
  if (at + target.length < flat.length && /[a-z]/.test(flat[at + target.length])) return 9;
  // A name that is too short to be known on its own has to be a large part
  // of the name of the file, so that it does not match every file on the
  // server.
  if (target.length < shortestName) {
    const maker = tight(brand);
    const bare = maker && flat.startsWith(maker) ? flat.slice(maker.length) : flat;
    if (target.length / bare.length < 0.6) return 9;
  }
  // The name of the file carries the name of the phone and something more,
  // and the something more is the name of another phone: the file is about
  // a different model. The word that tells them apart is at the end of the
  // name of the file, because that is where the maker puts it: "Galaxy S24
  // Ultra" and "Galaxy A54 5G".
  //
  // The words are the ones that makers use to tell two models of the same
  // family apart. The file "Galaxy A03 Core" holds the picture of the Core,
  // and the phone here is the plain A03, so the file is refused.
  const rest = flat.slice(flat.indexOf(target) + target.length);
  const withoutYear = rest.replace(madeIn, '');
  if (modelWord.test(withoutYear)) return 9;
  // A letter right after the number tells a model apart too: the file
  // "Galaxy A04e" holds the picture of the A04e, and not of the A04.
  if (/^[a-z]/.test(rest) && /\d$/.test(target)) return 9;
  // The name of the phone is the front of the name of another phone: the
  // phone "Galaxy A" is the front of "Galaxy A51", so the file of the A51 is
  // not the file of the phone "Galaxy A". The digits that follow may be the
  // year the photograph was taken, which makers put in the name of the
  // photograph: "Samsung Galaxy A03 2022" is the picture of the A03.
  if (/^\d/.test(rest) && !madeIn.test(rest)) return 9;
  if (flat.startsWith(target)) return 1;
  if (flat.endsWith(target)) return 2;
  return 3;
}

// Whether the name of a file is that of a picture of a phone.
//
// A file whose name says it is a moment out of a video, or a photograph of
// the phone in a hand, or the mark of the maker rather than the phone, is
// not the picture of the phone that a person wants to see in a list. The
// file is still a picture, and its licence still counts, but it is not the
// one that is shown.
//
// @param {string} name the name of the file
// @return {boolean} true when the file may be shown as the phone
function showableName(name) {
  const flat = tight(name);
  // The name as it is written, in small letters. The marks between the
  // words are needed to tell one word from the next: "Locomotive" must not
  // be found inside "Locomotives".
  const written = String(name || '').toLowerCase();
  const words = written.split(/[^a-z]+/).filter(Boolean);
  // A moment out of a video, or a part of a set of photographs of a phone
  // that was taken apart.
  if (/\d{2}:\d{2}|\d{4}p|video|handson|impressions|unboxing|review|teardown|disassembl/.test(flat)) return false;
  // The mark of the maker, or a diagram, rather than the phone.
  if (/(?:logo|icon|symbol|diagram|chart|map|box|packag|case|cover)/.test(flat)) return false;
  // One side of the phone rather than the phone: "Galaxy A26 5G (Back)" and
  // "Samsung Galaxy A30s (front)" show the back or the front of the phone
  // and not the whole of it. The word is inside brackets at the end of the
  // name, so it is looked for as a whole word there.
  if (/\b(?:front|back|side|rear|top|bottom|face|display|screen)\b/.test(written)) return false;
  // The same in the other languages the photographs are made in. The
  // Chinese word for the front of the phone and the word for the back of it
  // are written without a mark between them and the name, so they arrive
  // joined to it: "XPERIA Z5正面" is the front of the phone and not the
  // whole of it. The German word for the front is written with the name in
  // front of it: "Vorderseite Samsung Galaxy A52".
  if (/正面|背面|侧面|前面|后面/.test(written)) return false;
  if (/\b(?:vorderseite|rückseite|rueckseite|rueckansicht|vorn|hinten)\b/.test(written)) return false;
  // A file of a phone that is not the phone itself.
  if (/(?:sim|simulator|emulator|concept|render|mockup|placeholder|wallpaper|battery|charger|headphone|earbud)/.test(flat)) return false;
  // A picture of something the phone does rather than of the phone: "S
  // Voice of Samsung Galaxy Core" is a picture of the voice assistant, and
  // a picture of a game or of a program that runs on the phone is a picture
  // of the program.
  if (/\b(?:s[\s-]?voice|bixby|assistant|screenshot|screen\s?shot|gameplay|gaming)\b/.test(written)) return false;
  // A drawing rather than a photograph of the phone.
  if (/(?:vector|illustration|drawing|sketch|clipart|svg|graphical)/.test(flat)) return false;
  // A thing in the world that is not a phone: a bridge, a locomotive, a
  // letter of the alphabet, a village. The names of these things are the
  // same as the names of the cheap phones, and they are never pictures of a
  // phone.
  const things = new Set([
    'bridge', 'viaduct', 'locomotive', 'train', 'church', 'cathedral', 'monument', 'statue',
    'letter', 'alphabet', 'village', 'town', 'city', 'river', 'mountain', 'street', 'aircraft',
    'airplane', 'ship', 'boat', 'car', 'bike', 'tower', 'castle', 'palace', 'stadium', 'airport',
    'station', 'museum', 'library', 'font', 'typeface', 'specimen', 'coin', 'stamp',
    'postcard', 'poster', 'map', 'plan', 'plate', 'engraving', 'lithograph', 'painting',
  ]);
  if (words.some((word) => things.has(word))) return false;
  // The make of a car is a thing in the world as well. The make is often
  // written without a space and joined to the model: "RollsRoycePhantom6"
  // is one word and not two, so the make is looked for at the front of a
  // word as well as being a word of its own.
  //
  // The list holds only the makes whose name is not also the name of a
  // phone or a part of one. "Mini" and "Smart" are the names of cars and
  // are also the names of many phones — "Galaxy Mini", "Infinix Smart 4
  // Plus" — so they are not in the list, and a file with one of them in it
  // is a phone.
  const makers = new Set([
    'rollsroyce', 'mercedesbenz', 'bentley', 'bugatti', 'ferrari', 'porsche',
    'lamborghini', 'astonmartin', 'maserati', 'jaguar', 'landrover', 'volkswagen',
    'audi', 'bmw', 'toyota', 'honda', 'nissan', 'mazda', 'subaru', 'suzuki', 'hyundai',
    'kia', 'ford', 'chevrolet', 'chevy', 'cadillac', 'dodge', 'chrysler', 'tesla', 'volvo',
    'fiat', 'opel', 'peugeot', 'renault', 'citroen', 'skoda', 'daewoo', 'ssangyong',
    'jeep', 'dacia', 'lada', 'trabant', 'wartburg',
  ]);
  if (words.some((word) => {
    if (makers.has(word)) return true;
    // The make at the front of the word, as "rollsroycephantom" is.
    for (const maker of makers) {
      if (word.length > maker.length && word.startsWith(maker)) return true;
    }
    return false;
  })) return false;
  // A make of two words, as "Rolls-Royce" or "Aston Martin", is written with
  // a mark between the words, so the two words arrive apart. The parts are
  // looked for together.
  const pairs = new Set([
    'rolls royce', 'aston martin', 'land rover', 'mercedes benz', 'alfa romeo',
    'land rover', 'volks wagon',
  ]);
  for (let i = 0; i + 1 < words.length; i += 1) {
    if (pairs.has(words[i] + ' ' + words[i + 1])) return false;
  }
  // A letter with the name of a typeface after it: "D cursiva" is a
  // specimen of a font, and not a picture of the phone called "D".
  if (words.length > 1 && /^(?:cursiva|antiqua|italics?|bold|regular|black|roman|serif|sans|italic|bolditalic)$/.test(words[1])) return false;
  // A photograph of several phones at once is not the picture of one of
  // them: "Samsung Galaxy A30s, Samsung Galaxy A04s and Samsung Galaxy A16
  // 5G" is a row of phones on a table, and not the picture of the A16 5G.
  // The German word for "and" counts too, because the photographs on
  // Commons are made in every language.
  if (words.filter((word) => word === 'and' || word === 'und' || word === 'with').length > 0 && words.length > 6) return false;
  // A photograph taken *with* the phone, rather than of the phone: "A
  // beautiful sunrise shot by Galaxy A04s" is a picture of the sunrise.
  if (/\bby\b/.test(written)) return false;
  // A part of a car or of a machine, and not the phone: "Deutsche Telekom
  // Europa 10a - board 2" is a board of a machine.
  if (/\b(?:board|part|piece|component|module|panel|frame|chassis|casing)\b/.test(written)) return false;
  // A part of the phone rather than the phone: "Samsung Galaxy A40 –
  // Innenleben" is the phone taken apart, and "Samsung Galaxy A5 (2017)
  // (Black Sky) - Bottom" is its lower half. A person wants to see the whole
  // phone, so a part of it is not the picture of it. Every side is a part:
  // the top, the bottom, the left, the right, the back and the front.
  if (/\b(?:innenleben|interior|inside|bottom|top|left|right|detail|closeup|close|zoom|macro)\b/.test(written)) return false;
  // A crop of the phone: "Bagian atas Samsung galaxy A04e" is the upper part
  // of the phone. The words are in every language the photographs are made
  // in, so the English ones are given and the common ones are added.
  if (/\b(?:cropped|crop|portion|section|bagian|parte|piece)\b/.test(written)) return false;
  // A person holding the phone, rather than the phone: "Updating Samsung
  // Galaxy A20e, Winschoten (2019) 05" is a person in a street with the
  // phone in their hand, and the name of the town is in the name of the
  // file. The phone is there, but it is small, and the picture is of the
  // person and the town.
  if (/\b(?:updating|person|man|woman|hand|hands|holding|held|usage|in\s?use|daily|life|street|shop|store|secondhand|refurbished)\b/.test(written)) return false;
  // A close look at one part of the phone: "Close angled view of a Samsung
  // Galaxy A12's Camera" is the camera of the phone and not the phone.
  if (/\b(?:angled|angle|view\s+of|view of|of\s+a)\b/.test(written)) return false;
  return true;
}

// Whether the file is about this phone.
//
// The name of the phone has to be in the name of the file, and the file has
// to carry the maker as well when the name of the phone cannot stand on its
// own.
//
// A name cannot stand on its own when it is short, like the name "G2", and
// it cannot stand on its own when it carries no number, like the name
// "Absolute". Samsung sold a phone called "Absolute" and Commons has a
// photograph of a town called "Absolute Mississauga", so only a file that
// carries the maker in front of the name is the picture of the phone.
//
// A name that carries a number is a series of phones, and the series is
// known well enough on its own: the file "Galaxy A03 Core" is the picture of
// the phone "Galaxy A03 Core", and the file "Samsung Galaxy A05 2024" is the
// picture of the phone "Galaxy A05".
//
// @param {string} name the name of the file
// @param {string} wanted the name of the phone
// @param {string} brand the name of the maker
// @return {boolean} true when the file may be the picture of this phone
function aboutPhone(name, wanted, brand) {
  const flat = tight(name);
  const target = tight(wanted);
  if (!target || !flat.includes(target)) return false;
  // A name of nothing but digits is not a name. It cannot stand on its own,
  // and the maker of such a row is a bare code as well, so there is no file
  // that could be about this phone.
  if (onlyDigits.test(target)) return false;
  // A name that carries a number is known on its own, and so is a name that
  // is long enough to be told from the other names.
  const standsAlone = target.length >= shortestName && /\d/.test(target);
  if (standsAlone) return true;
  const maker = tight(brand);
  // Otherwise the maker has to be in the file as well. Without a maker there
  // is nothing to tell the phone from the rest of the world.
  return Boolean(maker) && flat.includes(maker);
}

// The names to look under.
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
  const clean = String(title || '').trim();
  const maker = String(brand || '').trim();
  const terms = [clean];
  if (maker && !tight(clean).startsWith(tight(maker))) terms.push(maker + ' ' + clean);
  return [...new Set(terms.filter(Boolean))];
}

// How long one request to Commons may take.
//
// The server is a free one that is run by people, so the wait is short and
// the request gives up rather than holding the run up. The limit is applied
// twice: once to the request itself, and once to the whole wait, because a
// request that has answered with its headers can still hang while the body
// is being read, and a stalled body must not stop the run.
const requestLimit = 20_000;

// The answer of the server, or nothing when it does not answer in time.
//
// @param {Function} fetch the function that fetches a page
// @param {object} params the question
// @param {number} limit how long the wait may be
// @return {Promise<object|undefined>} the answer, or nothing when the server
//   did not answer in time
async function api(fetch, params, limit = requestLimit) {
  const url = commons + '/w/api.php?' + new URLSearchParams({ format: 'json', ...params });
  const attempt = (async () => {
    const response = await fetch(url, {
      credentials: 'omit', signal: AbortSignal.timeout(limit),
      headers: { 'User-Agent': userAgent },
    });
    if (!response.ok || !response.body) throw new Error('The picture server is unavailable.');
    return response.json();
  })();
  // A request that is given up on may still fail afterwards, and a failure
  // that nobody is waiting for is a failure that stops the run. The failure
  // is swallowed here, because the request was given up on on purpose.
  attempt.catch(() => {});
  // The wait is bounded from the outside as well, so that a request that
  // hangs in the body cannot hold the run up for ever.
  let timer;
  const guard = new Promise((done) => { timer = setTimeout(() => done(undefined), limit); });
  try {
    return await Promise.race([attempt, guard]);
  } finally {
    clearTimeout(timer);
  }
}

// The picture of a phone, when Commons has one.
//
// The search is made with the name as it was given and with the name with a
// space before the number, because that is how the name is often written:
// the catalogue says "HONOR Magic7 Pro" and the file says "Honor Magic 7
// Pro", and a search for the first does not find the second.
//
// The queries a name is looked for under.
//
// The first one is always the name as it was given. The second is the name
// with the maker in front of it, and the third and the fourth are those two
// with a space before the number, because that is how a name is often
// written: the catalogue says "HONOR Magic7 Pro" and the file says "Honor
// Magic 7 Pro".
//
// The later ones are worth having when a phone is looked for once and the
// answer matters. They are not worth having when every name of a list of
// thirty-seven thousand is looked for: the later queries were measured over
// two hundred and thirty-six names of the catalogue and did not find a
// single picture that the first query had not found, and every name that
// was found at all was found by the first query. So a long run may ask for
// the first query only, and the name of the phone is still the one that is
// used.
//
// @param {string} title the name the phone is sold under
// @param {string} brand the name of the maker
// @return {string[]} the queries to ask, in the order they are asked
function queriesFor(title, brand) {
  const terms = searchTerms(title, brand);
  return [...new Set(terms.flatMap((term) => [term, term.replace(/([A-Za-z])(\d)/g, '$1 $2')]))];
}

// @param {Function} fetch the function that fetches a page
// @param {string} title the name the phone is sold under
// @param {string} brand the name of the maker
// @param {object} options the width of the picture, the pause between two
//   requests, how long one request may wait, and how many of the queries
//   are asked
// @return {Promise<object|undefined>} the picture, or nothing when there is
//   none
async function findPhoto(fetch, title, brand = '', { width = 500, pause = 0, limit = requestLimit, queries = 0 } = {}) {
  // A name of nothing but digits is not a name, so it is not looked for at
  // all: the server is not asked about it, and the phone is shown without a
  // picture rather than with the picture of a windmill.
  if (onlyDigits.test(tight(title))) return undefined;
  const all = queriesFor(title, brand);
  // A cap of zero means every query is asked, which is the whole search.
  const asked = queries > 0 ? all.slice(0, queries) : all;
  const pages = [];
  for (const query of asked) {
    const result = await api(fetch, {
      action: 'query', generator: 'search', gsrsearch: 'filetype:bitmap ' + query,
      gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo',
      iiprop: 'url|extmetadata', iiurlwidth: String(width),
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    }, limit);
    pages.push(...Object.values(result?.query?.pages || {}));
    if (pause) await new Promise((done) => setTimeout(done, pause));
  }
  // The file whose name is the name of the phone is the picture of the
  // phone. The name of a file is not always the plain name of the phone:
  // the picture of a phone that came in a certain colour is filed as
  // "Arrière du Google Pixel 10 Pro pierre de lune de 256 Go", and the
  // picture of a phone in a shop is filed as "Google Pixel 8 Pro, shown in
  // Shibuya Stream". So a file is taken when its name carries the name of
  // the phone, and the file whose name is closest to the name of the phone
  // is the one that is used.
  const candidates = pages
    .map((page) => ({ page, rank: nameRank(fileName(page.title), String(title || '').trim(), brand) }))
    .filter((entry) => entry.rank < 9)
    .filter((entry) => showableName(fileName(entry.page.title)))
    .filter((entry) => aboutPhone(fileName(entry.page.title), String(title || '').trim(), brand))
    .sort((a, b) => a.rank - b.rank);
  for (const { page } of candidates) {
    const photo = licensedPhoto(page.imageinfo?.[0]);
    if (!photo) continue;
    // The categories of the file say what the picture is of. A file that is
    // filed under a person, a landscape, a painting or a building is not a
    // picture of the phone, whatever its name says, and the next candidate
    // is tried.
    //
    // The categories are only asked for when the picture is otherwise
    // sound, so that a file that is refused for its name or its licence
    // costs no extra request.
    const name = fileName(page.title);
    const categories = await categoriesOf(fetch, page.title, { limit });
    if (!aboutThePhone(name, String(title || '').trim(), categories)) continue;
    return { file: name, ...photo };
  }
  return undefined;
}

// A runtime lookup includes camera metadata and subject categories in the
// same request. Try the catalogue's file first, then search by model.
async function* modelPhotographs(fetch, title, brand, known) {
  if (!title || onlyDigits.test(tight(title))) return;
  const queries = [];
  if (known?.source?.startsWith(commons + '/wiki/File:')) {
    queries.push({ titles: decodeURIComponent(known.source.slice((commons + '/wiki/').length)).replace(/_/g, ' ') });
  }
  const terms = searchTerms(title, brand);
  const filenameQuery = title.replace(/[^\p{L}\p{N} +.-]/gu, ' ').trim();
  queries.push({ generator: 'search', gsrsearch: 'filetype:bitmap intitle:"' + filenameQuery + '"', gsrnamespace: '6', gsrlimit: '12' });
  queries.push({ generator: 'search', gsrsearch: 'filetype:bitmap ' + terms.at(-1), gsrnamespace: '6', gsrlimit: '12' });
  const seen = new Set();
  for (const query of queries) {
    const result = await api(fetch, {
      ...query, action: 'query', prop: 'imageinfo|categories', cllimit: 'max',
      iiprop: 'url|extmetadata|metadata', iiurlwidth: '500',
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    }, 6000).catch(() => undefined);
    const pages = Object.values(result?.query?.pages || {}).map(page => ({
      page, name: fileName(page.title), rank: nameRank(fileName(page.title), title, brand),
    })).sort((a, b) => a.rank - b.rank);
    for (const { page, name, rank } of pages) {
      if (seen.has(page.title)) continue;
      seen.add(page.title);
      if (rank >= 9 || !showableName(name) || !aboutPhone(name, title, brand)) continue;
      const categories = (page.categories || []).map(category => category.title.replace(/^Category:/, ''));
      if (!aboutThePhone(name, title, categories)) continue;
      const takenWith = terms.map(term => tight('Taken with ' + term));
      if (categories.some(category => /screenshots?|illustrations?|renders?|drawings?/i.test(category)
        || takenWith.includes(tight(category)))) continue;
      const info = page.imageinfo?.[0];
      if (!info?.metadata?.some(tag => tag.name === 'Model' && typeof tag.value === 'string' && tag.value.trim())) continue;
      const photo = licensedPhoto(info);
      if (photo) yield photo;
    }
  }
}

module.exports = { aboutPhone, findPhoto, licensedPhoto, modelPhotographs, nameRank, queriesFor, searchTerms, showableName, tight };
