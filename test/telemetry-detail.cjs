'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {extraMeasurements} = require('../src/android-telemetry.cjs');
const {componentInfo} = require('../src/component-info.cjs');

test('radio sentinels, stale sensor events and inaccessible clocks stay unavailable', () => {
  const data={WIFI:'RSSI: -127',CELL:'LTE -95',NR:'NR 2147483647',UPTIME:'300',SENSORS:'Accelerometer: last 10 events\n 1 (ts=200, wall=12:00:00) 1, 2, 3,'};
  const {rows,facts}=extraMeasurements(name=>data[name] || '');
  assert.deepEqual(rows.map(r=>r.id),['cell0']);
  assert.equal(facts.find(f=>f.title==='Hardware real-time clock').text,'Not exposed by Android');
});
test('fresh samples preserve units and hardware clock is independent of system time', () => {
  const data={CLOCK:'2026-12-14T03:00:00Z',RTC:'1700000000',UPTIME:'300',SENSORS:'lsm6dsv Accelerometer Non-wakeup: last 50 events\n 1 (ts=299, wall=12:00:00) 3, 4, 0,'};
  const {rows,facts}=extraMeasurements(name=>data[name] || '');
  assert.equal(rows[0].value,'5.0 m/s²');
  assert.equal(facts.find(f=>f.title==='Hardware real-time clock').text,'2023-11-14T22:13:20Z');
});
test('battery cycle zero differs from an unreadable counter and capacity uses microampere-hours', () => {
  const data={CYCLES:'0',FULL:'3800000',DESIGN:'4000000'};
  const facts=Object.fromEntries(componentInfo(k=>data[k]||'').map(r=>[r.title,r.text]));
  assert.equal(facts['Battery cycle count'],'0');
  assert.equal(facts['Full capacity / design'],'95.0%');
  assert.equal(componentInfo(()=> '').find(r=>r.title==='Battery cycle count').text,'Not reported');
});
