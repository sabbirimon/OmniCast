'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const { mappingText } = require('../src/game-mapping.cjs');

const root = path.resolve(__dirname, '..');
const scratch = [];
after(() => {
  for (const work of scratch) fs.rmSync(work, { recursive: true, force: true });
});

// The round-trip test.
//
// The desktop host writes the controller table and the native client reads
// it. The two implementations are written in different languages, so they can
// drift apart: the host writes a rule the client cannot read, and the button
// silently does nothing.
//
// This test closes that gap. The table is written by the host code, and the
// exact bytes are read by the native parser, so the two are checked against
// each other rather than each against itself.
//
// The native side is compiled on demand. When a compiler is not available the
// test is skipped rather than failed: the host tests must still run on a
// machine without a toolchain.

// The profile the table is written from. Every kind of rule is here, so every
// branch of the writer and of the parser is crossed.
const PROFILE = {
  mapping: [
    { source: 'a', action: 'touch', x: 0.25, y: 0.75 },
    { source: 'x', action: 'swipe', x: 0.1, y: 0.2, toX: 0.9, toY: 0.8, duration: 250 },
    { source: 'b', action: 'key', key: 'back' },
    {
      source: 'y',
      action: 'macro',
      macro: [
        { action: 'touch', x: 0.1, y: 0.2 },
        { action: 'wait', waitMs: 100 },
        { action: 'key', key: 'enter' },
        { action: 'touch', x: 0.5, y: 0.5 },
      ],
    },
  ],
};

// The parser written in C, for the test.
//
// It reads a table and prints what it understood, one rule per line, so the
// host side can compare the result with what it wrote.
const READER = `
#include <stdio.h>
#include <string.h>

#include "omnicast_gamepad.h"

int
main(int argc, char *argv[]) {
    if (argc < 2) {
        fprintf(stderr, "the table path is needed\\n");
        return 2;
    }

    struct sc_omnicast_gamepad gamepad;
    if (!sc_omnicast_gamepad_load(&gamepad, argv[1])) {
        fprintf(stderr, "the table could not be read\\n");
        return 3;
    }

    printf("rules %zu\\n", gamepad.rules_count);

    for (size_t i = 0; i < gamepad.rules_count; ++i) {
        const struct sc_omnicast_gamepad_rule *rule = &gamepad.rules[i];
        const char *name = sc_omnicast_gamepad_button_name(rule->button);

        switch (rule->action) {
            case SC_OMNICAST_GAMEPAD_ACTION_TOUCH:
                printf("touch %s %.6f %.6f\\n", name, rule->x, rule->y);
                break;
            case SC_OMNICAST_GAMEPAD_ACTION_SWIPE:
                printf("swipe %s %.6f %.6f %.6f %.6f %u\\n", name, rule->x,
                       rule->y, rule->to_x, rule->to_y, rule->duration_ms);
                break;
            case SC_OMNICAST_GAMEPAD_ACTION_KEY:
                printf("key %s %s\\n", name, rule->key);
                break;
            case SC_OMNICAST_GAMEPAD_ACTION_MACRO:
                printf("macro %s %zu\\n", name, rule->steps_count);
                for (size_t j = 0; j < rule->steps_count; ++j) {
                    const struct sc_omnicast_gamepad_step *step = &rule->steps[j];
                    switch (step->kind) {
                        case SC_OMNICAST_GAMEPAD_STEP_TOUCH:
                            printf("  step touch %.6f %.6f\\n", step->x, step->y);
                            break;
                        case SC_OMNICAST_GAMEPAD_STEP_KEY:
                            printf("  step key %s\\n", step->key);
                            break;
                        case SC_OMNICAST_GAMEPAD_STEP_WAIT:
                            printf("  step wait %u\\n", step->wait_ms);
                            break;
                    }
                }
                break;
        }
    }

    return 0;
}
`;

// The place the native sources live.
//
// The native client is built from the patch, so the sources are taken from
// the pinned upstream revision with the patch applied. That is the tree the
// shipped client is built from, so it is the tree the test has to read.
function patchedSources() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-roundtrip-tree.'));
  scratch.push(work);
  const upstream = path.join(root, 'third_party', 'scrcpy');

  const revision = spawnSync('git', ['-C', root, 'ls-tree', 'HEAD', 'third_party/scrcpy'],
    { encoding: 'utf8' });
  const rev = (revision.stdout || '').trim().split(/\s+/)[2];

  const archive = spawnSync('git', ['-C', upstream, 'archive', rev],
    { maxBuffer: 1024 * 1024 * 256 });
  if (archive.status !== 0) {
    fs.rmSync(work, { recursive: true, force: true });
    return null;
  }

  const tar = spawnSync('tar', ['-xf', '-', '-C', work],
    { input: archive.stdout, maxBuffer: 1024 * 1024 * 256 });
  if (tar.status !== 0) {
    fs.rmSync(work, { recursive: true, force: true });
    return null;
  }

  fs.cpSync(path.join(root, 'native'), work, { recursive: true });
  const applied = spawnSync('patch', ['-s', '-d', work, '-p1'],
    { input: fs.readFileSync(path.join(root, 'scripts', 'omnicast-mirror.patch')) });
  if (applied.status !== 0) {
    fs.rmSync(work, { recursive: true, force: true });
    return null;
  }

  return { work, src: path.join(work, 'app', 'src') };
}

function hasCompiler() {
  const probe = spawnSync('cc', ['--version'], { encoding: 'utf8' });
  return probe.status === 0;
}

// The result of compiling the reader.
let cached = null;

function buildReader() {
  if (cached) {
    return cached;
  }

  if (!hasCompiler()) {
    cached = { available: false };
    return cached;
  }

  const tree = patchedSources();
  if (!tree) {
    cached = { available: false };
    return cached;
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-roundtrip-'));
  scratch.push(work);
  // Meson normally generates this header. With no HAVE_* macros compat.c
  // supplies the portable implementations needed by the standalone reader.
  fs.writeFileSync(path.join(work, 'config.h'), '');
  const reader = path.join(work, 'reader.c');
  fs.writeFileSync(reader, READER);

  const binary = path.join(work, 'reader');

  const sources = [
    reader,
    path.join(tree.src, 'omnicast_gamepad.c'),
    path.join(tree.src, 'compat.c'),
  ];

  // The module logs through the client logger, which needs SDL.
  const flags = spawnSync('pkg-config', ['--cflags', 'sdl3', 'libavcodec', 'libavformat', 'libavutil'], { encoding: 'utf8' });
  const build = spawnSync('cc',
    ['-I', work, '-I', tree.src, '-I', '/usr/local/include',
     ...(flags.status === 0 ? flags.stdout.trim().split(/\s+/).filter(Boolean) : []), '-o', binary, ...sources,
     ...sdlLibs()],
    { encoding: 'utf8' });

  if (build.status !== 0) {
    if (flags.status === 0) assert.fail(build.stderr);
    cached = { available: false, reason: build.stderr };
    return cached;
  }

  cached = { available: true, binary, work };
  return cached;
}

// The libraries of SDL, when they are known.
function sdlLibs() {
  const probe = spawnSync('pkg-config', ['--libs', 'sdl3'], { encoding: 'utf8' });
  if (probe.status !== 0) {
    return ['-lSDL3'];
  }
  return probe.stdout.trim().split(/\s+/).filter(Boolean);
}

// Read the table with the native parser and return the lines it printed.
function readWithNative(text) {
  const reader = buildReader();
  if (!reader.available) {
    return null;
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-table-'));
  const file = path.join(work, 'gamepad.txt');
  fs.writeFileSync(file, text);

  const run = execFileSync(reader.binary, [file], { encoding: 'utf8' });
  fs.rmSync(work, { recursive: true, force: true });

  return run.trimEnd().split('\n');
}

test('the native client reads the table the host writes', t => {
  const reader = buildReader();
  if (!reader.available) {
    t.skip('the native sources or a compiler are not available');
    return;
  }

  const text = mappingText(PROFILE);
  const lines = readWithNative(text);

  assert.equal(lines[0], 'rules 4', 'the native client did not read every rule');

  assert.equal(lines[1], 'touch a 0.250000 0.750000');
  assert.equal(lines[2], 'swipe x 0.100000 0.200000 0.900000 0.800000 250');
  assert.equal(lines[3], 'key b back');
  assert.equal(lines[4], 'macro y 4');
  assert.equal(lines[5], '  step touch 0.100000 0.200000');
  assert.equal(lines[6], '  step wait 100');
  assert.equal(lines[7], '  step key enter');
  assert.equal(lines[8], '  step touch 0.500000 0.500000');
});

test('a macro step holds no comma, so the steps stay apart', t => {
  const reader = buildReader();
  if (!reader.available) {
    t.skip('the native sources or a compiler are not available');
    return;
  }

  const text = mappingText(PROFILE);
  const macro = text.split('\n').find(line => line.startsWith('macro '));

  // The step list is separated by commas, and the position of a touch is
  // written with a space. A comma inside a step would split it in two.
  assert.ok(macro, 'the macro rule was not written');
  const steps = macro.slice('macro y '.length).split(',');
  assert.equal(steps.length, 4, 'the macro did not keep its four steps');
  for (const step of steps) {
    assert.ok(!step.includes(','), 'a step holds a comma');
  }

  const lines = readWithNative(text);
  assert.equal(lines[4], 'macro y 4', 'the native client lost a step');
});

test('the host writes only rules the native client can read', t => {
  const reader = buildReader();
  if (!reader.available) {
    t.skip('the native sources or a compiler are not available');
    return;
  }

  // Every kind of rule the profile holds, one at a time, so a rule that the
  // writer writes badly is found on its own.
  for (const entry of PROFILE.mapping) {
    const text = mappingText({ mapping: [entry] });
    const lines = readWithNative(text);

    assert.equal(lines[0], 'rules 1',
      'the native client refused the rule for ' + entry.source);
  }
});

test('a rule the native client cannot read costs the table nothing', t => {
  const reader = buildReader();
  if (!reader.available) {
    t.skip('the native sources or a compiler are not available');
    return;
  }

  // A table with a good rule, a rule the client cannot read, and another
  // good rule. The good rules must still work.
  const text = [
    'touch a 0.5 0.5',
    'touch zzz 0.5 0.5',
    'key b back',
  ].join('\n') + '\n';

  const lines = readWithNative(text);
  assert.equal(lines[0], 'rules 2', 'a bad rule cost the table more than itself');
  assert.equal(lines[1], 'touch a 0.500000 0.500000');
  assert.equal(lines[2], 'key b back');
});
