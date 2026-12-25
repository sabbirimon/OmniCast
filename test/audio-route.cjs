'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  AUDIO_ROUTES,
  AUDIO_ROUTE_HINTS,
  AUDIO_ROUTE_ITEMS,
  DEFAULT_ROUTE,
  audioRoute,
  canDuplicateSound,
  capturesSound,
  computerPlayback,
  duplicatesSound,
  followerOptions,
  leaderOptions,
  phoneKeepsSound,
  phoneSilenced,
  playsOnClients,
  playsOnComputer,
  routeForPhone,
  routeHint,
  sourceForRoute,
} = require('../src/audio-route.cjs');
const { mirrorArgs } = require('../src/devices.cjs');
const { normalizePreferences } = require('../src/preferences.cjs');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

const args = (options) => mirrorArgs('SERIAL', 'Window', { size: '720', fps: '30', ...options });

test('the routes are device, pc, clients, device+pc and off', () => {
  assert.deepEqual(AUDIO_ROUTES, ['device', 'pc', 'clients', 'device+pc', 'off']);
});

test('the page shows a name for every route', () => {
  assert.deepEqual(AUDIO_ROUTE_ITEMS.map(([value]) => value), AUDIO_ROUTES);
  for (const [, title] of AUDIO_ROUTE_ITEMS) assert.ok(title && title.length > 2);
});

test('the default route is the phone', () => {
  // "By default phone": a mirror should not take the sound away from the
  // phone, and the phone's own volume is what the user knows.
  assert.equal(DEFAULT_ROUTE, 'device');
  assert.equal(audioRoute('nonsense'), 'device');
  assert.equal(audioRoute(undefined), 'device');
  assert.equal(audioRoute(''), 'device');
});

test('a known route is kept', () => {
  for (const route of AUDIO_ROUTES) assert.equal(audioRoute(route), route);
});

test('the route says where the sound is heard', () => {
  assert.equal(playsOnComputer('pc'), true);
  assert.equal(playsOnComputer('device'), false);
  assert.equal(playsOnComputer('clients'), false);
  assert.equal(playsOnComputer('device+pc'), true);
  assert.equal(playsOnComputer('off'), false);
  assert.equal(playsOnClients('clients'), true);
  assert.equal(playsOnClients('pc'), false);
  assert.equal(playsOnClients('device+pc'), false);
});

test('the phone keeps its own sound on the device route and on the both route', () => {
  assert.equal(phoneKeepsSound('device'), true);
  assert.equal(phoneKeepsSound('pc'), false);
  assert.equal(phoneKeepsSound('clients'), false);
  assert.equal(phoneKeepsSound('device+pc'), true);
  assert.equal(phoneKeepsSound('off'), false);
});

test('the phone is silenced only where the sound is played elsewhere', () => {
  assert.equal(phoneSilenced('pc'), true);
  assert.equal(phoneSilenced('clients'), true);
  assert.equal(phoneSilenced('device'), false);
  assert.equal(phoneSilenced('device+pc'), false);
});

test('the both route is the one that duplicates the sound', () => {
  assert.equal(duplicatesSound('device+pc'), true);
  assert.equal(duplicatesSound('pc'), false);
  assert.equal(duplicatesSound('device'), false);
});

test('every route explains itself', () => {
  for (const route of AUDIO_ROUTES) {
    const hint = routeHint(route);
    assert.ok(hint.length > 10, 'the hint for ' + route + ' is too short');
    assert.match(hint, /[.!]$/);
  }
});

test('the hints are published for every route', () => {
  for (const route of AUDIO_ROUTES) {
    assert.equal(AUDIO_ROUTE_HINTS[route], routeHint(route),
      'the published hint for ' + route + ' is not the one the module gives.');
  }
});

test('the computer plays the sound on its own route and on the both route', () => {
  assert.equal(computerPlayback({ source: 'output', route: 'pc' }), true);
  assert.equal(computerPlayback({ source: 'output', route: 'device' }), false);
  assert.equal(computerPlayback({ source: 'output', route: 'clients' }), false);
  assert.equal(computerPlayback({ source: 'output', route: 'device+pc' }), true);
  assert.equal(computerPlayback({ source: 'output', route: 'off' }), false);
});

test('a muted source is never played', () => {
  assert.equal(computerPlayback({ source: 'off', route: 'pc' }), false);
  assert.equal(computerPlayback({ source: 'off', route: 'device+pc' }), false);
});

test('the route does not change what is heard', () => {
  assert.equal(sourceForRoute('output', 'device'), 'output');
  assert.equal(sourceForRoute('output', 'pc'), 'output');
  assert.equal(sourceForRoute('output', 'clients'), 'output');
  assert.equal(sourceForRoute('mic', 'clients'), 'mic');
});

test('the both route takes the playback source', () => {
  // The client duplicates the audio of the playback source only, so the
  // route has to choose it.
  assert.equal(sourceForRoute('output', 'device+pc'), 'playback');
  assert.equal(sourceForRoute('mic', 'device+pc'), 'playback');
});

test('the muted route takes nothing', () => {
  assert.equal(sourceForRoute('output', 'off'), 'off');
});

test('a muted source stays muted on every route', () => {
  for (const route of AUDIO_ROUTES) assert.equal(sourceForRoute('off', route), 'off');
});

test('the sound is only taken from the phone when it is played elsewhere', () => {
  assert.equal(capturesSound({ source: 'output', route: 'device' }), false);
  assert.equal(capturesSound({ source: 'output', route: 'pc' }), true);
  assert.equal(capturesSound({ source: 'output', route: 'clients' }), true);
  assert.equal(capturesSound({ source: 'output', route: 'device+pc' }), true);
  assert.equal(capturesSound({ source: 'output', route: 'off' }), false);
  assert.equal(capturesSound({ source: 'off', route: 'pc' }), false);
});

test('the device route asks the phone for no audio at all', () => {
  const list = args({ audio: 'output', audioRoute: 'device' });
  assert.ok(list.includes('--no-audio'));
  assert.ok(!list.includes('--audio-source=output'));
});

test('the computer route takes the sound and plays it', () => {
  const list = args({ audio: 'output', audioRoute: 'pc' });
  assert.ok(list.includes('--audio-source=output'));
  assert.ok(!list.includes('--no-audio'));
  assert.ok(!list.includes('--no-audio-playback'));
});

test('the clients route takes the sound but keeps the computer quiet', () => {
  const list = args({ audio: 'output', audioRoute: 'clients' });
  assert.ok(list.includes('--audio-source=output'));
  assert.ok(list.includes('--no-audio-playback'));
});

test('the both route duplicates the sound and silences nothing', () => {
  // --audio-dup is the upstream way of saying "capture it and let the phone
  // keep playing". It is only accepted with the playback source.
  const list = args({ audio: 'output', audioRoute: 'device+pc' });
  assert.ok(list.includes('--audio-source=playback'));
  assert.ok(list.includes('--audio-dup'));
  assert.ok(!list.includes('--no-audio'));
  assert.ok(!list.includes('--no-audio-playback'));
});

test('the muted route asks for nothing at all', () => {
  const list = args({ audio: 'output', audioRoute: 'off' });
  assert.ok(list.includes('--no-audio'));
  assert.ok(!list.some((item) => item.startsWith('--audio-source=')));
  assert.ok(!list.includes('--audio-dup'));
});

test('a muted source never reaches the phone', () => {
  const list = args({ audio: 'off', audioRoute: 'pc' });
  assert.ok(list.includes('--no-audio'));
  assert.ok(!list.some((item) => item.startsWith('--audio-source=')));
});

test('an unknown route keeps the sound on the phone', () => {
  const list = args({ audio: 'output', audioRoute: 'nonsense' });
  assert.ok(list.includes('--no-audio'));
  assert.ok(!list.includes('--audio-dup'));
});

test('a phone older than Android 13 cannot duplicate the audio', () => {
  // The client duplicates the audio with a playback capture, and Android only
  // allows that from Android 13.
  assert.equal(canDuplicateSound(33), true);
  assert.equal(canDuplicateSound(34), true);
  assert.equal(canDuplicateSound(32), false);
  assert.equal(canDuplicateSound(29), false);
  assert.equal(canDuplicateSound(0), false);
});

test('a phone that cannot duplicate the audio keeps the sound on the phone', () => {
  assert.equal(routeForPhone('device+pc', 33), 'device+pc');
  assert.equal(routeForPhone('device+pc', 30), 'device');
  assert.equal(routeForPhone('device+pc', 0), 'device');
});

test('the other routes are not affected by the age of the phone', () => {
  for (const route of ['device', 'pc', 'clients', 'off']) {
    assert.equal(routeForPhone(route, 30), route);
    assert.equal(routeForPhone(route, 34), route);
  }
});

test('the lead phone of a wall is silent on the computer', () => {
  const lead = leaderOptions('clients', 'output');
  assert.equal(lead.audio, 'output');
  assert.equal(lead.audioRoute, 'clients');
});

test('the lead phone of a wall follows the both route', () => {
  const lead = leaderOptions('device+pc', 'output');
  assert.equal(lead.audio, 'output');
  assert.equal(lead.audioRoute, 'device+pc');
});

test('a follower phone plays its own sound on the clients route', () => {
  const follower = followerOptions('clients');
  assert.equal(follower.audio, 'off');
  assert.equal(follower.audioRoute, 'device');
});

test('a follower phone is silent on every other route', () => {
  for (const route of ['device', 'pc', 'device+pc', 'off']) {
    const follower = followerOptions(route);
    assert.equal(follower.audio, 'off');
    assert.equal(follower.audioRoute, undefined);
  }
});

test('the route is a stored preference and the phone is the default', () => {
  assert.equal(normalizePreferences({}).audioRoute, 'device');
  assert.equal(normalizePreferences({ audioRoute: 'device' }).audioRoute, 'device');
  assert.equal(normalizePreferences({ audioRoute: 'clients' }).audioRoute, 'clients');
  assert.equal(normalizePreferences({ audioRoute: 'device+pc' }).audioRoute, 'device+pc');
  assert.equal(normalizePreferences({ audioRoute: 'off' }).audioRoute, 'off');
});

test('an unknown stored route falls back to the phone', () => {
  assert.equal(normalizePreferences({ audioRoute: 'loudspeakers' }).audioRoute, 'device');
  assert.equal(normalizePreferences({ audioRoute: 42 }).audioRoute, 'device');
});

test('the mirror panel offers the route next to the sound', () => {
  assert.ok(renderer.includes("selectElement('Sound goes to', 'audioRoute', audioRoutes()"),
    'The mirror panel has no route selector.');
});

test('the route selector is hidden while the sound is muted', () => {
  assert.ok(renderer.includes("config.audio === 'off' ? '' : selectElement"),
    'The route selector is shown even when nothing is heard.');
});

test('the panel says where the sound is going while a mirror runs', () => {
  assert.ok(renderer.includes("active?.audioRoute"), 'The panel cannot read where the sound is going.');
  assert.ok(renderer.includes('Sound: '), 'The panel does not show where the sound is going.');
});

test('the session publishes the route it is using', () => {
  assert.ok(main.includes('audioRoute: options.audioRoute'), 'The session does not publish where the sound is going.');
});

test('the settings form has a sound management section', () => {
  assert.ok(renderer.includes('Sound management'), 'There is no sound management section.');
  assert.ok(renderer.includes("choices('Sound goes to','audioRoute',audioRoutes())"),
    'The sound management section has no route selector.');
});

test('the route explains itself on the settings page', () => {
  assert.ok(renderer.includes('id="sound-route-hint"'), 'There is no route hint.');
  assert.ok(renderer.includes('hints[event.target.value]'),
    'The hint does not follow the choice.');
});

test('the mirror panel shows what the route means', () => {
  assert.ok(renderer.includes('audioRouteHints()[config.audioRoute]'),
    'The mirror panel does not explain the route.');
});

test('the page reads the route list from the main process', () => {
  // The page cannot require() the module, so the list is published. That is
  // what keeps the dropdown and the module from disagreeing.
  assert.ok(main.includes('audioRouteItems: AUDIO_ROUTE_ITEMS'),
    'The route list is not published.');
  assert.ok(main.includes('audioRouteHints: AUDIO_ROUTE_HINTS'),
    'The route hints are not published.');
  assert.ok(renderer.includes('state.audioRouteItems'),
    'The page does not read the published route list.');
  assert.ok(renderer.includes('state.audioRouteHints'),
    'The page does not read the published route hints.');
});

test('the route is sent with the session', () => {
  assert.ok(main.includes('normalizeAudioRoute(request.audioRoute)'),
    'The route is not read from the session request.');
});

test('the route is remembered when a mirror starts', () => {
  assert.ok(main.includes('saveSettings({ audioRoute })'),
    'The route is not remembered.');
});

test('the phone age is taken into account', () => {
  assert.ok(main.includes('routeForPhone(audioRoute, target.sdk)'),
    'The route is not checked against the phone.');
});

test('the group wall follows the route', () => {
  assert.ok(main.includes('leaderOptions(route, settings.audio)'),
    'The lead phone of the wall does not follow the route.');
  assert.ok(main.includes('followerOptions(route)'),
    'The follower phones of the wall do not follow the route.');
});
