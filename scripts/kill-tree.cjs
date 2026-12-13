'use strict';
// Kill a spawned app and everything it started.
//
// The app starts a renderer, a GPU process and a few helpers. Killing the
// parent alone leaves them behind, and they keep their windows open and
// their icons in the dock. So the whole tree is killed: the parent first,
// and then every child that is still left.
//
// Usage:
//   const { spawnApp, killTree } = require('./kill-tree.cjs');
//   const child = spawnApp(...);
//   killTree(child);
const { spawn, execFileSync } = require('node:child_process');

/**
 * The children of a process, one level deeper each time.
 *
 * @param {number} pid the process
 * @return {number[]} the pids of the children
 */
function childrenOf(pid) {
  try {
    const out = execFileSync('/bin/ps', ['-o', 'pid=,ppid=', '-ax'], { encoding: 'utf8' });
    const kids = [];
    const parents = new Map();
    for (const line of out.split('\n')) {
      const [child, parent] = line.trim().split(/\s+/).map(Number);
      if (!child || !parent) continue;
      if (!parents.has(parent)) parents.set(parent, []);
      parents.get(parent).push(child);
    }
    const walk = (node) => {
      for (const child of parents.get(node) || []) {
        kids.push(child);
        walk(child);
      }
    };
    walk(pid);
    return kids;
  } catch {
    return [];
  }
}

/**
 * Kill a process and everything it started.
 *
 * @param {object} child the spawned process
 */
function killTree(child) {
  if (!child || child.killed) return;
  const pid = child.pid;
  const tree = childrenOf(pid);
  try { process.kill(pid, 'SIGTERM'); } catch { /* it is already gone */ }
  for (const kid of tree.reverse()) {
    try { process.kill(kid, 'SIGKILL'); } catch { /* it is already gone */ }
  }
  setTimeout(() => {
    for (const kid of childrenOf(pid)) {
      try { process.kill(kid, 'SIGKILL'); } catch { /* it is already gone */ }
    }
    try { process.kill(pid, 'SIGKILL'); } catch { /* it is already gone */ }
  }, 400).unref();
}

module.exports = { killTree, childrenOf };
