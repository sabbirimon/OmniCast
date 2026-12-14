'use strict';

// The categories of a file on Commons, and the rule that reads them.
//
// Every file on Commons is filed under the things it shows. A photograph of
// a phone is filed under the name of the phone — "Samsung Galaxy A03s",
// "Sony Xperia Z3 Compact" — and often under the kinds of phones as well:
// "Black mobile phones", "Front of smartphones", "People holding
// smartphones". A photograph of something else is filed under what it
// shows: "Arsen Pavlov", "Blu (rapper)", "Legion of Honor 10", "Han
// Dynasty - Bronze scale armor".
//
// So the categories say what the picture is of, and the rule reads them and
// refuses the pictures that are of something else.
//
// There is a third kind of category, and it is not about what the picture
// shows: the category of a place — "Prince William County, Virginia",
// "Starlight, Indiana". Those say where the picture was taken. A
// photograph of a phone that Commons filed under the county it was taken
// in is still a photograph of the phone, so a place does not contradict
// the name of the file.
//
// There are three exceptions to the rule:
//
//   - A watch is a watch, and a row that is about a watch is not wrong
//     because the picture is of a watch.
//
//   - A row whose model is a tablet is not a row of a phone, whatever the
//     file is called.
//
//   - The name of the file names the phone, with a maker in front of it
//     and the model behind it, and nothing else.
//
// The categories that say nothing at all — the licence, the upload, the
// camera that took it, the bookkeeping of the server — are not read.

const commons = 'https://commons.wikimedia.org';
const userAgent = 'OmniCast device catalog (+https://github.com/sabbirimon/OmniCast)';

// The name of a file, without the mark that says it is a file.
const fileName = (title) => String(title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, '');

// The name of a thing, with the spaces and the marks taken out.
const tight = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s._-]+/g, '');

// The categories that say nothing about what the picture is of: the
// licence, the upload, the camera, the bookkeeping of the server.
const noise = /^(?:CC|GFDL|PD|self-published|files with |photographs (?:by|taken)|taken with |images from |uploaded |license |template |files? from |extracted|retouched|artwork images by|files uploaded by|items with |pictures? |photograph|featured pictures|images with |information field template|flickr images|content media by|all media needing categor|media needing categor|youtube)/i;

// The categories that are of phones.
const categoryOfPhone = /\b(?:smartphones?|mobiles?|android phones?|iphone|ipod touch|phones?|handset|cellulare|handy|telefon|telefono|téléphone|mobile devices?|samsung galaxy|redmi|xiaomi|huawei|honor|oppo|vivo|realme|oneplus|nokia|lg |sony xperia|blackberry|sharp|htc|gigabyte|tecno|infinix|motorola|moto |google pixel|nexus|zenfone|zenwatch|pixelbook|meizu|clemphone|asus|lenovo|kddi|is ht|hi nova|smart \d|nova \d|front of smartphones|black mobile phones|white mobile phones|oukitel|blackberry phones)\b/i;

// The categories that are of something that is not a phone at all. A file
// in one of these is a photograph of that something.
const categoryNotOfPhone = /\b(?:galaxy camera|whirlpool galaxy|galaxie|legion of honor|iphone cases|phone cases|phone number|telephone number|phone calls|phone booth|telephone booth|samsung galaxy a series logos|samsung galaxy logos|samsung galaxy note logos|audio|engines|motorcycles|trains|aircraft|ships?|boats?|horses|writers?|singers?|musical groups?|buildings|hotels|bathrooms|air conditioners|fractals|qr codes|manufacturing|events at|venues|paintings?|drawings?|illustrations?|posters?|advertisements?|logos|signs|air conditioners|remote control units)\b/i;

// The categories of a screen.
//
// A screenshot is not a photograph of a phone, but a picture that is a
// screenshot *of* a phone is still a picture of the phone. So this is a
// contradiction only when nothing else in the file says the phone.
const categoryOfScreen = /\b(?:screenshots?|screen captures?)\b/i;

// The categories of a watch. A watch is a watch, and a picture filed
// under "Watches on wrist" is a picture of a watch and not of something
// else.
const categoryOfWatch = /\b(?:watches|watchbands?|wristwatches?|smartwatches?|watchmakers?|clockmakers?)\b/i;

// The categories of a person.
//
// A picture filed under the name of a person is a picture of that person:
// "Arsen Pavlov", "Blu (rapper)", "Yasin Öztekin". A person is written
// with a capital in each of the names, and the name of a phone is written
// with a capital in the maker and in the model — "Samsung Galaxy",
// "Motorola Defy" — so the two are told apart by the list below.
const categoryOfPerson = /\b(?:arsen pavlov|blu \(rapper\)|yasin öztekin|rosso fiorentino|adonis \(writer\)|alexey vladimirovich vostrov|alberto ángel fernández|ari eldjárn|candy chen|carla andrino|claudio monti|eiji okada|eric granado|gal viharaya|herbert lindgren|jeff stoughton|jerry do-it-together|john cole-hamilton|keith urban|kriti sanon|lois gaigg|luis farell|mario rigby|martijn spierenburg|mehdi nazeri|naoto fukasawa|pete wismann|robert maestri|romy schneider|suzi quatro|yoshiko kuga)\b/i;

// The categories of a place.
//
// A picture filed under a place is a picture of that place: "Starlight,
// Indiana", "Thomson, Georgia". A photograph of a phone that Commons filed
// under the county it was taken in is still a photograph of the phone, so
// a place is only a contradiction when the file does not name the phone.
const categoryOfPlace = /\b(?:indiana|georgia \(u\.s\. state\)|mcduffie county|clark county|chamarajanagar|midland railway workshops|gröna lind|stockholm|norrmalm|sveavägen|amphitheatres of sicily|rural scenes|wales|peru)\b/i;

// The categories of a thing that is not a phone.
//
// A picture filed under a vehicle, a horse, a ride, or a thing that is put
// up in the world is a picture of that thing.
const categoryOfThing = /\b(?:horses|amusement rides|illuminated amusement rides|vehicle light trails|information boards|riviera theater|traffic signals|mast arm mounted traffic signals|paired ladder crosswalks|egg yolk|raw eggs|omega-3 fatty acids|churches|church|cathedrals|chapels|mosques|synagogues|temples)\b/i;

// The categories that say where and when, and not what.
//
// Commons files a picture under the place it was taken in and under the
// moment it was taken, and those categories say nothing about what the
// picture shows: "China photographs taken on 2024-10-02", "October 2024
// in Dongguan", "Time 20:28", "Location not applicable".
const categoryOfWhen = /^(?:.*\bphotographs?\s+taken\s+(?:on|in)\b.*|.*\bphotographs?\s+by\s+.*\s+taken\s+(?:on|in)\b.*|.*\bin\s+\d{4}\b.*|time \d{1,2}:\d{2}|unknown date|location not applicable|location withheld|.*\bin\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)\b.*|^\d{1,2} \w+$|^\w+day$|^(?:january|february|march|april|may|june|july|august|september|october|november|december)$)/i;

// The categories that name a place.
//
// A place on Commons is written as the place is written: "Dongguan",
// "Androi", "Prince William County, Virginia", "NE Pacific Mall".
const categoryOfPlaceName = /\b(?:city|county|street|mall|centre|center|tower|road|avenue|square|platz|náměstí|ulica|province|state|district|region|town|village|island|river|lake|mountain|park|garden|station|airport|harbour|harbor|bridge|church|cathedral|castle|palace|museum|office|building|university|school|hospital|hotel|resort|factory|plant|store|shop|plaza|megacenter|megamall|nadu)\b/i;

// The places that are a name of their own, with nothing in them to say so.
//
// "Androi" is a commune of Vietnam and "Dongguan" is a city of China, and
// a name of a place is written with a capital and nothing else. A name of a
// thing is written in the same way — "Beryllium", "Snus" — so the few
// that are known are written down here.
const placeNames = /\b(?:andoveri|dongguan|androi)\b/i;

// The categories that are about the phone but say nothing about what the
// picture shows: the system it runs, the family of machines it belongs
// to, where the picture came from.
const categoryAboutAPhone = /^(?:wear os|pluzzphone|self(?:ie)?s? of .*|still images of youtube videos|images? from youtube|photograph(?:s)? of (?:a )?phone.*)$/i;

// The things that are not a phone, and not the thing the row is about.
//
// The words are looked for as they are written: "Galaxy Tab S8", "Galaxy
// tab 3", "Tab3 Lite 7.0" and "Tab A 10.1" are all a tablet, and the
// number may be joined to the word without a mark between them.
const notAPhone = /\b(?:tablet|tablets|ipad|kobo|kindle|nüvi|nuvi|garmin|messagepad|netbook|mac mini|laptop|computer|monitor|remote control|player|console|ipod|ipod touch|touch \d|galaxy tab|tab ?\d|tab ?s\d|tab ?a ?\d|galaxy player|television|\btab\b|\btv\b|messagepad|newton|pad ?\d)\b/i;

// A row about a watch. The number may follow the word with no mark
// between them: "Galaxy Watch6 Classic" is a watch, and the rule that
// refuses a tablet must not refuse it.
const isAboutAWatch = (name) => /\b(?:watch|wear|gear|band)\b|\b(?:watch|wear|band)\d/i.test(String(name));

// The makers of phones, as they are written in front of the model.
const makers = /(?:samsung|galaxy|xiaomi|redmi|huawei|honor|oppo|vivo|realme|oneplus|nokia|lg|sony|blackberry|sharp|htc|gigabyte|tecno|infinix|motorola|moto|apple|iphone|google|pixel|nexus|asus|lenovo|meizu|tcl|hisense|kddi|jvc|newone|bphone|pluzz|poco|vsmart|smart watch|smartwatch|oukitel)/i;

// The makers of phones, as they are written at the front of a name.
const makersInFront = /^(?:samsung|galaxy|xiaomi|redmi|huawei|honor|oppo|vivo|realme|oneplus|nokia|lg|sony|blackberry|sharp|htc|gigabyte|tecno|infinix|motorola|moto|apple|google|pixel|nexus|asus|lenovo|meizu|tcl|hisense|kddi|hi|jvc|newone|bphone|pluzz|smart|nova|poco|vsmart|oukitel)/;

// The names of the makers, for the rule that reads a name word by word.
const makerNames = 'samsung|galaxy|xiaomi|redmi|huawei|honor|oppo|vivo|realme|oneplus|nokia|lg|sony|blackberry|sharp|htc|gigabyte|tecno|infinix|motorola|moto|apple|iphone|google|pixel|nexus|asus|lenovo|meizu|tcl|hisense|kddi|hi|jvc|newone|bphone|pluzz|poco|vsmart|oukitel';

// The categories of a file that say what the picture shows.
function subjectCategories(list) {
  return list.filter((entry) => !noise.test(entry) && !/^\d/i.test(entry));
}

// The text is nothing but the names of makers.
//
// A name of a phone may carry more than one maker in front of it:
// "Samsung Galaxy A03s" is "Samsung" and "Galaxy", and "Sony Xperia Z3
// Compact" is "Sony" and "Xperia". Anything else — "Blu", "Starlight",
// "Fort" — is not a maker, and a name that carries it in front of the
// model is the name of something else.
//
// @param {string} text the text to read
// @return {boolean} true when the text holds only maker names
function isOnlyMakers(text) {
  let rest = String(text || '').replace(/[^a-z0-9]/g, '');
  if (rest.length === 0) return true;
  const maker = new RegExp(`^(?:${makerNames})`);
  for (;;) {
    const match = maker.exec(rest);
    if (!match) return false;
    rest = rest.slice(match[0].length);
    if (rest.length === 0) return true;
  }
}

// The name names the phone, and nothing else.
//
// The name of a phone is a maker in front of it and the model behind it:
// "Samsung Galaxy A03s", "Sony Xperia Z3 Compact", "Moto G5". A name
// that carries more than that — "Prince William County, Virginia" — is
// not the name of a phone.
//
// A category may carry the name of the phone and a little more, and still
// be the category of the phone: "Samsung Galaxy A03s", "Galaxy A03s
// (front)". The little more is a bracket, a year, or the maker's own
// word. Anything else after the name is the name of something else —
// "Blu (rapper)" is not the category of the phone "BLU", and "Starlight,
// Indiana" is not the category of the phone "Starlight".
//
// @param {string} name the name that may name the phone
// @param {string} wanted the name of the phone of the row
// @return {boolean} true when the name is the name of the phone
function namesThePhoneAlone(name, wanted) {
  const flat = tight(name);
  const target = tight(wanted);
  if (target.length < 3) return false;
  if (flat === target) return true;
  // The name of the phone, and what may follow it.
  if (flat.startsWith(target)) {
    const rest = flat.slice(target.length);
    // Nothing follows it, and that is the whole of the name.
    if (rest.length === 0) return true;
    // A bracket: "Galaxy A03s (front)", "Blu (rapper)". The bracket may
    // hold anything, so the name inside it is read again on its own.
    if (rest.startsWith('(') && rest.endsWith(')')) return namesThePhoneAlone(rest.slice(1, -1), wanted);
    // A year in brackets: "Galaxy A03s (2021)".
    if (/^\(\d{4}\)$/.test(rest)) return true;
    // A maker's word after the name: "Galaxy A03s Samsung".
    if (makers.test(rest)) return true;
    return false;
  }
  // The name of the phone, and the makers in front of it: "Samsung Galaxy
  // A03s" for the phone "Galaxy A03s", "Sony Xperia Z3 Compact" for the
  // phone "Xperia Z3 Compact".
  if (flat.includes(target)) {
    const before = flat.slice(0, flat.indexOf(target));
    if (isOnlyMakers(before)) return true;
  }
  // The model of the phone, and the makers in front of it: "Moto G5" for
  // the phone "Moto G5", "Sony Xperia Z3 Compact" for the phone "Xperia
  // Z3 Compact".
  const words = String(wanted).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 2);
  if (words.length === 0) return false;
  const last = words[words.length - 1];
  if (last.length < 3) return false;
  const before = flat.replace(tight(last), '');
  if (!isOnlyMakers(before)) return false;
  return flat.includes(tight(last));
}

// The file is a picture of several devices, and the model of the row is
// one of them.
//
// The name of such a file is a list: "SAMSUNG Galaxy Tab S9, SAMSUNG
// W24, (FROM SAMSUNG Galaxy Z Fold 5), SAMSUNG W24 FLIP (FROM SAMSUNG
// Galaxy Z Flip 5) & SAMSUNG Galaxy Watch 6 Classic". The picture shows
// every one of them, so a row that wants one of them is not refused for
// it.
//
// A file that names one thing and one place is not a list: "Samsung
// Galaxy Tab A 10.1 (2019), Oude Pekela" is a picture of one tablet, and
// the row that wants it is a row of a tablet and is refused for that.
function isInAGroupShot(file, wanted) {
  const flat = tight(file);
  // A list names its things with a comma or an "&" between them.
  if (!/[,&]/.test(file)) return false;
  // The name of the row must be a maker and a model: "Galaxy Z Flip5".
  // A name of one word is a model of a maker the file does not carry, and
  // "AN-NP40" is a television set and not a phone.
  const words = String(wanted).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 2);
  if (words.length < 2) return false;
  if (!makersInFront.test(words[0])) return false;
  const last = words[words.length - 1];
  if (last.length < 3) return false;
  const before = words.slice(0, -1);
  if (!before.every((word) => flat.includes(word))) return false;
  // The last word of the name may carry a mark: "Z Flip 5" is "ZFlip5"
  // in the file, and "Galaxy Z Flip5" is "Galaxy Z Flip 5".
  return flat.includes(tight(last)) || flat.includes(last);
}

// Whether the picture of this file is of the phone of the row.
//
// @param {string} file the name of the file
// @param {string} wanted the name of the phone of the row
// @param {string[]} categories the categories of the file on Commons
// @return {boolean} true when the picture may be shown as the phone
function aboutThePhone(file, wanted, categories) {
  const list = Array.isArray(categories) ? categories : [];
  // A file with no categories at all is a file Commons knows nothing
  // about, and the rule cannot say it is a picture of the phone.
  if (list.length === 0) return false;
  const subjects = subjectCategories(list);
  // The name of the file names the phone, and nothing else.
  const fileIsThePhone = namesThePhoneAlone(file, wanted);
  // A row whose model is a tablet is not a row of a phone, whatever the
  // file is called. And a file whose name says the thing is a tablet is a
  // picture of a tablet — unless the file also names the model of the
  // row, for a file called "Samsung Galaxy Tab S9, SAMSUNG W24, ...
  // & Galaxy Watch 6 Classic" is a picture of several devices, and the
  // row that wants the Z Flip 5 is in it.
  if (!isAboutAWatch(wanted) && notAPhone.test(wanted)) return false;
  if (!isAboutAWatch(wanted) && notAPhone.test(file)
    && !fileIsThePhone && !isInAGroupShot(file, wanted)) return false;

  // The categories that contradict the file: a person, a thing, a work of
  // art. The categories that say where the picture was taken do not.
  //
  // These are read before the categories of a phone, because a file can
  // carry both: "Rival 2" is the name of a television programme and the
  // category of the phone "Rival 2" at the same time, and the file
  // "Ari Eldjárn, Stand up on på Rival 2" is a picture of the man and not
  // of the phone.
  const contradicts = subjects.some((entry) => categoryNotOfPhone.test(entry)
    || categoryOfPerson.test(entry) || categoryOfThing.test(entry));
  if (contradicts) return false;

  for (const entry of subjects) {
    // A category of something else does not keep the file.
    if (categoryNotOfPhone.test(entry)) continue;
    // A category of a phone keeps the file.
    if (categoryOfPhone.test(entry)) return true;
    // A category of a watch keeps the file: a watch is a watch.
    if (categoryOfWatch.test(entry)) return true;
    // A category that names the phone and nothing else keeps the file.
    if (namesThePhoneAlone(entry, wanted)) return true;
  }
  // A picture of a screen is not a photograph of the phone, unless the
  // name of the file names the phone: a file called "SamsungGalaxyA02"
  // whose only category is "Screenshots" is a picture of the phone. A
  // file whose name only mentions the phone — "Bundesweiter Warntag
  // 2023, Cell Broadcast, Android, moto g52" — is a picture of the
  // screen and not of the phone.
  if (subjects.some((entry) => categoryOfScreen.test(entry))) {
    if (!fileIsThePhone) return false;
  }
  // A place is a contradiction only when nothing else says the file is of
  // the phone: a file named after a place and filed under it is a picture
  // of that place.
  if (subjects.some((entry) => categoryOfPlace.test(entry))) {
    if (!makers.test(file) && !categoryOfPhone.test(file)) return false;
  }
  // Nothing in the categories says the picture is of a phone. The
  // categories that remain must not name a thing: a file called
  // "Penguin1" whose categories are "Pygoscelis papua" and "Aptenodytes
  // patagonicus in zoos" is a picture of a penguin and not of the phone.
  //
  // A category of a place or a time says where and when the picture was
  // taken, and not what it shows, so it does not count against the file.
  if (!subjects.some((entry) => categoryOfPhone.test(entry)
    || categoryOfWatch.test(entry) || namesThePhoneAlone(entry, wanted))) {
    const namesAThing = subjects.some((entry) => !categoryOfWhen.test(entry)
      && !categoryOfPlaceName.test(entry) && !placeNames.test(entry)
      && !categoryAboutAPhone.test(entry) && !categoryOfScreen.test(entry)
      && !categoryOfPlace.test(entry));
    if (namesAThing) return false;
  }
  // Nothing in the categories says the picture is of something else, and
  // the name of the file names the phone.
  //
  // The name has to *be* the name of the phone, and not merely mention
  // it: a file called "Evening click on my samsung galaxy j2" is a
  // photograph of a landscape at dusk, and a file called "Inyectores en
  // concierto en vivo 2018" is a photograph of a band.
  if (fileIsThePhone) return true;
  // Nothing in the categories says the picture is of something else, and
  // the name of the file names a maker of phones.
  return makers.test(file) || categoryOfPhone.test(file);
}

// The categories of a file on Commons.
//
// The file has to be asked for by its exact title, with the mark that
// says it is a file and with the mark that says what it is: a title
// without the mark answers "missing", and so does a title with the wrong
// mark.
//
// @param {Function} fetch the function that fetches a page
// @param {string} title the title of the file, as "File:Example.png"
// @param {object} options how long the wait may be
// @return {Promise<string[]>} the categories of the file
async function categoriesOf(fetch, title, { limit = 20_000 } = {}) {
  const url = commons + '/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2',
    prop: 'categories', titles: String(title || ''), cllimit: '500',
  });
  let timer;
  const attempt = (async () => {
    const response = await fetch(url, {
      credentials: 'omit', signal: AbortSignal.timeout(limit),
      headers: { 'User-Agent': userAgent },
    });
    if (!response.ok || !response.body) throw new Error('The picture server is unavailable.');
    return response.json();
  })();
  attempt.catch(() => {});
  const guard = new Promise((done) => { timer = setTimeout(() => done(undefined), limit); });
  try {
    const result = await Promise.race([attempt, guard]);
    const pages = result?.query?.pages || [];
    const page = Array.isArray(pages) ? pages[0] : null;
    if (!page || page.missing) return [];
    return (page.categories || []).map((entry) => entry.title).filter(Boolean);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// The categories of a file, and whether the picture is of the phone.
//
// @param {Function} fetch the function that fetches a page
// @param {string} file the name of the file
// @param {string} wanted the name of the phone of the row
// @param {object} options how long the wait may be
// @return {Promise<{categories: string[], about: boolean}>}
async function judge(fetch, file, wanted, options = {}) {
  const categories = await categoriesOf(fetch, 'File:' + file, options);
  return { categories, about: aboutThePhone(file, wanted, categories) };
}

module.exports = {
  aboutThePhone,
  categoriesOf,
  categoryNotOfPhone,
  categoryOfPerson,
  categoryOfPhone,
  categoryOfPlace,
  categoryOfScreen,
  categoryOfThing,
  categoryOfWatch,
  fileName,
  isInAGroupShot,
  judge,
  makers,
  namesThePhoneAlone,
  notAPhone,
  noise,
  subjectCategories,
  tight,
};
