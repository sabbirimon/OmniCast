'use strict';

const catalogUrl = 'https://storage.googleapis.com/play_public/supported_devices.csv';
const wikidata = 'https://www.wikidata.org';
const commons = 'https://commons.wikimedia.org';
const userAgent = 'OmniCast device catalog (+https://github.com/sabbirimon/OmniCast)';
const normalize = (value = '') => value.trim().toLowerCase().replace(/\s+/g, ' ');
const family = (value) => /^(?:xiaomi|redmi|poco)$/.test(value) ? 'xiaomi' : value;

function readCatalog(buffer) {
  const csv = Buffer.from(buffer);
  const contents = csv.toString(csv[0] === 0xff && csv[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
  const [header, ...lines] = contents.split(/\r?\n/);
  if (header !== 'Retail Branding,Marketing Name,Device,Model') throw new Error('Unexpected Google Play catalog format.');
  const index = new Map();
  for (const line of lines) {
    if (!line) continue;
    const cells = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((cell) =>
      cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"').trim() : cell.trim());
    if (cells.length !== 4) continue;
    const [brand, title, device, model] = cells;
    const key = normalize(model || device);
    if (!key) continue;
    const entry = { brand, title: title.length > 128 ? '' : title, device: normalize(device) };
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(entry);
  }
  if (!index.size) throw new Error('The Google Play catalog is empty.');
  return index;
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

async function findImage(fetch, title, brand = '') {
  const terms = [...new Set([title, brand && !normalize(title).startsWith(normalize(brand) + ' ') ? brand + ' ' + title : title])];
  const exact = new Set(terms.map(normalize));
  const matches = await Promise.all(terms.map(async (search) => (await api(fetch, wikidata, {
    action: 'wbsearchentities', language: 'en', search, limit: '8', type: 'item',
  })).search || []));
  const ids = [...new Set(matches.flat().filter((item) => /^Q\d+$/.test(item.id)
    && [item.label, item.match?.text].filter(Boolean).some((text) => exact.has(normalize(text)))).map(({ id }) => id))];
  if (ids.length !== 1) return undefined;
  const { entities } = await api(fetch, wikidata, { action: 'wbgetentities', ids: ids[0], props: 'claims' });
  const claims = entities?.[ids[0]]?.claims;
  const values = (property) => (claims?.[property] || []).filter((claim) => claim.rank !== 'deprecated')
    .map((claim) => claim.mainsnak?.datavalue?.value).filter(Boolean);
  if (!values('P31').some((value) => pictureNames.has(value.id))) return undefined;
  const files = values('P18').filter((file) => typeof file === 'string' && !/[|\n]/.test(file) && /\.(?:jpe?g|png|webp)$/i.test(file));
  if (!files.length) return undefined;
  const result = await api(fetch, commons, { action: 'query', prop: 'imageinfo', titles: 'File:' + files[0],
    iiprop: 'url|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl' });
  const photo = Object.values(result.query?.pages || {})[0]?.imageinfo?.[0];
  const url = photo?.thumburl || photo?.url;
  const metadata = photo?.extmetadata;
  const license = metadata?.LicenseShortName?.value || '';
  const licenseUrl = metadata?.LicenseUrl?.value || '';
  const author = (metadata?.Artist?.value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!safeIncludes(['thumb.wikimedia.org', 'upload.wikimedia.org'], url)
    || !safeIncludes(['commons.wikimedia.org'], photo?.descriptionurl)
    || !(/^(?:Public domain|CC0)/i.test(license) || /^CC BY(?:-SA)? [\d.]+/i.test(license)
      && author && safeIncludes(['creativecommons.org'], licenseUrl))) return undefined;
  return { url, source: photo.descriptionurl, license, licenseUrl, author };
}

module.exports = { catalogUrl, download, findImage, findModel, readCatalog };
