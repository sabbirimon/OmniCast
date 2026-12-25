'use strict';

// What a transfer actually cost.
//
// A transfer that feels slow can be slow because of the phone, the cable or
// the app, and there is no way to tell which from the fact that it finished.
// The numbers here are the ones that tell them apart: how many bytes moved,
// how many seconds it took, and how fast that was.
//
// Nothing here carries a serial, a path or a name. A transfer is counted, not
// identified, so what is published can never point at one file or one phone.

// The units of a size. A kilobyte here is a thousand bytes, because that is
// what the phone's own tools report and what the transfer rates are quoted
// in.
const UNITS = ['B', 'kB', 'MB', 'GB', 'TB'];

/**
 * A size, as it is read.
 *
 * @param {number} bytes how many bytes
 * @return {string} the size
 */
function size(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return (unit === 0 ? Math.round(value) : value.toFixed(1)) + ' ' + UNITS[unit];
}

/**
 * A number of seconds, as it is read.
 *
 * @param {number} ms how many milliseconds
 * @return {string} the time
 */
function seconds(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return Math.round(ms) + ' ms';
  const total = ms / 1000;
  if (total < 60) return total.toFixed(1) + ' s';
  // The seconds are rounded from the whole, not from what is left after the
  // minutes are taken off. Rounding the remainder could reach sixty, so a
  // transfer of a little under two minutes read "1 min 60 s".
  const whole = Math.round(total);
  return Math.floor(whole / 60) + ' min ' + (whole % 60) + ' s';
}

/**
 * The rate a transfer ran at.
 *
 * @param {number} bytes how many bytes
 * @param {number} ms how many milliseconds it took
 * @return {string} the rate
 */
function transferRate(bytes, ms) {
  if (!Number.isFinite(bytes) || !Number.isFinite(ms) || bytes <= 0 || ms <= 0) return '';
  const megabytes = (bytes / 1e6) / (ms / 1000);
  return megabytes.toFixed(megabytes >= 10 ? 1 : 2) + ' MB/s';
}

/**
 * One finished transfer, as the panel shows it.
 *
 * @param {object} entry what the transfer did
 * @return {object} the row
 */
function transferRow(entry = {}) {
  const bytes = Number(entry.bytes) || 0;
  const ms = Number(entry.ms) || 0;
  const parts = [];
  if (bytes > 0) parts.push(size(bytes));
  if (ms > 0) parts.push(seconds(ms));
  const rate = transferRate(bytes, ms);
  if (rate) parts.push(rate);
  return {
    // The direction, so the panel says which way the bytes went.
    direction: entry.direction === 'push' ? 'To the phone' : 'From the phone',
    // What was moved, without saying which file. The count is enough.
    count: Number(entry.count) || 0,
    bytes,
    ms,
    // The one line the panel shows.
    text: parts.length ? parts.join(' · ') : 'nothing moved',
  };
}

/**
 * The transfers of one phone, newest first.
 *
 * @param {object[]} transfers every transfer that has finished
 * @param {number} limit how many to keep
 * @return {object[]} the rows
 */
function transferRows(transfers = [], limit = 20) {
  if (!Array.isArray(transfers)) return [];
  return transfers
    .filter(entry => entry && Number.isFinite(Number(entry.ms)))
    .slice(0, limit)
    .map(transferRow);
}

/**
 * The total of every transfer, so the panel can show what the session cost.
 *
 * @param {object[]} transfers every transfer that has finished
 * @return {object} the totals
 */
function transferTotals(transfers = []) {
  const list = Array.isArray(transfers) ? transfers : [];
  const bytes = list.reduce((sum, entry) => sum + (Number(entry?.bytes) || 0), 0);
  const ms = list.reduce((sum, entry) => sum + (Number(entry?.ms) || 0), 0);
  return {
    count: list.length,
    bytes,
    ms,
    size: size(bytes),
    time: seconds(ms),
    rate: transferRate(bytes, ms),
  };
}

module.exports = {
  seconds,
  size,
  transferRate,
  transferRow,
  transferRows,
  transferTotals,
};
