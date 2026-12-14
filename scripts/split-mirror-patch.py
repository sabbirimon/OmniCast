#!/usr/bin/env python3
"""Split the OmniCast native patch into two layers.

The patch holds two different kinds of change:

  * files that are entirely ours, which upstream does not have at all, and
  * edits to files that upstream owns.

A rebase onto a new upstream release only ever conflicts with the second kind.
So the first kind is taken out of the patch and kept in the tree, where the
build copies it into place, and the patch is left holding only the edits.

This rewrites the patch in place and writes the new files under native/.

Run it from the root of the project:

    python3 scripts/split-mirror-patch.py
"""

import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATCH = os.path.join(ROOT, 'scripts', 'omnicast-mirror.patch')
NATIVE = os.path.join(ROOT, 'native')
UPSTREAM = os.path.join(ROOT, 'third_party', 'scrcpy')

# The files that are ours. They live in the tree, not in the patch.
ADDED = [
    'app/src/omnicast_encoder.c',
    'app/src/omnicast_encoder.h',
    'app/src/omnicast_gamepad.c',
    'app/src/omnicast_gamepad.h',
    'app/src/omnicast_gamepad_input.c',
    'app/src/omnicast_gamepad_input.h',
    'app/src/omnicast_keyboard.c',
    'app/src/omnicast_keyboard.h',
    'app/src/omnicast_keymap.c',
    'app/src/omnicast_keymap.h',
    'app/src/omnicast_relay.c',
    'app/src/omnicast_relay.h',
    'app/src/omnicast_stream.c',
    'app/src/omnicast_stream.h',
    'app/tests/test_hid_gamepad.c',
    'app/tests/test_omnicast_gamepad.c',
]


def split_chunks(text):
    """The patch as a list of per-file chunks, each starting with its header."""
    return re.split(r'(?m)^(?=diff --git )', text)


def added_body(chunk):
    """The lines of a new file, without the diff furniture."""
    body = []
    started = False
    for line in chunk.split('\n'):
        if not started:
            if line.startswith('@@'):
                started = True
            continue
        if line.startswith('diff --git '):
            break
        if line.startswith('+') or line == '':
            body.append(line)
            continue
        if line.startswith('\\ No newline'):
            continue
        raise SystemExit('A line of a new file is not an addition: ' + line)
    while body and body[-1] == '':
        body.pop()
    return body


def added_hunk(chunk):
    """The hunk header of a new file, with the right line count."""
    match = re.search(r'(?m)^@@ -0,0 \+1,(\d+) @@', chunk)
    if not match:
        raise SystemExit('A new file has no hunk header.')
    count = int(match.group(1))
    body = added_body(chunk)
    if len(body) != count:
        raise SystemExit('A new file says %d lines and carries %d.' % (count, len(body)))
    # The text of the file is the body without the leading plus.
    text = ''.join(line[1:] + '\n' for line in body)
    return '@@ -0,0 +1,%d @@' % count, text


def main():
    if not os.path.exists(PATCH):
        raise SystemExit('The patch is missing: ' + PATCH)
    text = open(PATCH, encoding='utf8', errors='surrogateescape').read()
    chunks = split_chunks(text)

    kept = []
    written = []
    for chunk in chunks:
        if not chunk.startswith('diff --git'):
            continue
        name = re.match(r'diff --git a/(.*?) b/', chunk).group(1)
        if name in ADDED:
            if not re.search(r'(?m)^new file mode', chunk):
                raise SystemExit(name + ' is not a new file in the patch.')
            # The file is ours. It is checked against upstream below, and it
            # is written into the tree.
            target = os.path.join(NATIVE, name)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            header, body = added_hunk(chunk)
            with open(target, 'w', encoding='utf8', errors='surrogateescape') as handle:
                handle.write(body)
            written.append(name)
        else:
            kept.append(chunk)

    missing = [name for name in ADDED if name not in written]
    if missing:
        raise SystemExit('These files are not in the patch: ' + ', '.join(missing))

    # The files we took out must not exist upstream, or they are not ours and
    # the tree copy would overwrite an upstream file.
    revision = subprocess.run(
        ['git', '-C', ROOT, 'ls-files', '-s', 'third_party/scrcpy'],
        capture_output=True, text=True, check=True).stdout.split()
    rev = revision[1]
    for name in ADDED:
        result = subprocess.run(
            ['git', '-C', UPSTREAM, 'cat-file', '-e', rev + ':' + name],
            capture_output=True)
        if result.returncode == 0:
            raise SystemExit(name + ' exists upstream, so it cannot be copied over it.')

    with open(PATCH, 'w', encoding='utf8', errors='surrogateescape') as handle:
        handle.write(''.join(kept))

    print('Moved %d files into native/.' % len(written))
    print('The patch now holds %d files.' % sum(1 for c in kept if c.startswith('diff --git')))


if __name__ == '__main__':
    main()
