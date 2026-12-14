'use strict';

// How long an input takes to leave this computer.
//
// The benchmark script measures the same thing on a bench, with the phone on
// the other end of the cable. This measures it while the app is running, so
// the number in the panel is the number of this session and not a figure
// from another machine.
//
// What is measured is the part the app controls: the time from the moment
// the key is handed to the relay to the moment the socket has taken it. The
// rest of the journey — the phone's own input handling — belongs to the
// phone and is not something the app can time.
//
// The number is a reading of a sample of keys, so it is kept as a rolling
// average with the spread beside it, rather than as a single lucky sample.

// How many samples the average is taken over. The window is short enough
// that a change of route shows up, and long enough that one slow key does
// not make the number jump around.
const WINDOW = 30;

// The samples of one route.
//
// A sample is the milliseconds a single input took. The samples are kept in
// the order they arrived, and the oldest falls off the end.
class LatencyMeter {
  constructor(window = WINDOW) {
    this.window = window;
    this.samples = [];
  }

  /**
   * Add one measurement.
   *
   * @param {number} ms how long the input took
   * @return {object} the reading after the sample was added
   */
  add(ms) {
    if (!Number.isFinite(ms) || ms < 0) return this.reading();
    this.samples.push(ms);
    if (this.samples.length > this.window) this.samples.shift();
    return this.reading();
  }

  /**
   * The reading of the samples so far.
   *
   * @return {object} the average, the spread and the count
   */
  reading() {
    const count = this.samples.length;
    if (!count) return { count: 0, average: 0, median: 0, spread: 0, text: '' };
    const sorted = [...this.samples].sort((a, b) => a - b);
    const total = sorted.reduce((sum, value) => sum + value, 0);
    const average = total / count;
    // The median is what a person feels, because the average is pulled by
    // the one slow sample.
    const middle = count % 2
      ? sorted[(count - 1) / 2]
      : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
    // The spread is the gap between the middle and the worst, so a link
    // that is going bad shows up before the average moves much.
    const spread = sorted[count - 1] - middle;
    return {
      count,
      average: round(average),
      median: round(middle),
      spread: round(spread),
      // The one line the panel shows.
      text: count < 5 ? '' : round(middle) + ' ms',
    };
  }

  /** Forget every sample. */
  reset() {
    this.samples = [];
  }
}

const round = value => Math.round(value * 100) / 100;

/**
 * The reading of a meter, as the panel shows it.
 *
 * @param {object} meter the meter
 * @return {object[]} the rows
 */
function rows(meter) {
  const reading = meter?.reading?.() || {};
  const list = [];
  const add = (label, value) => { if (value) list.push({ label, value }); };
  if (reading.count) add('Input delay', reading.text || (reading.median + ' ms'));
  // The spread is only worth showing once there are enough samples for it
  // to mean something.
  if (reading.count >= 5) add('Slowest key', round(reading.spread) + ' ms above the usual');
  return list;
}

module.exports = {
  LatencyMeter,
  WINDOW,
  rows,
};
