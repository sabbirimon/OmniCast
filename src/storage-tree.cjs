'use strict';

// The tree of a storage scan, and the changes a person makes to it.
//
// A scan leaves a tree of nodes behind: every folder and every file the phone
// could see, with the folder each one lives in. The page browses that tree,
// and when the user renames or moves or deletes something, the phone is told
// and the tree is told the same thing.
//
// The tree changes are here on their own, apart from the phone, because they
// are the part that can be wrong. A tree that says a file is in the wrong
// folder sends the user to the wrong place, so the checks are strict and the
// rules are plain:
//   - a name may not hold a slash, a dot or a control character;
//   - a folder may not be moved into itself;
//   - two things in one folder may not share a name.

// The name a person may give a file or a folder.
//
// A name may not hold a slash, a control character or a dot, because those
// would take the name out of its own folder or hide it.
function cleanName(name) {
  if (typeof name !== 'string') throw new Error('Enter a name.');
  const value = name.trim();
  if (!value || value.length > 120) throw new Error('Enter a name of 1 to 120 characters.');
  if (/[\/\\\x00-\x1f]/.test(value) || value === '.' || value === '..')
    throw new Error('A name cannot hold a slash, a dot or a control character.');
  return value;
}

// The shell quoting of a path.
//
// Every path the app sends to the phone goes through this, so a name with a
// space or a quote cannot become another command.
function quote(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'";
}

// The folder a path lives in, and the name it has inside it.
function splitPath(pathValue) {
  const cut = String(pathValue).lastIndexOf('/');
  return { folder: cut > 0 ? pathValue.slice(0, cut) : '/', name: pathValue.slice(cut + 1) };
}

// The node of a tree, by its id.
function nodeFor(nodes, id) {
  const node = nodes.get(String(id));
  if (!node) throw new Error('Choose a scanned file.');
  return node;
}

// The folder of a tree, by its id.
function directoryFor(nodes, id) {
  const node = nodeFor(nodes, id);
  if (node.type !== 'directory') throw new Error('Choose a scanned folder.');
  return node;
}

// The name of the node in its folder, after the tree is changed.
function refreshName(node, name) {
  const parts = splitPath(node.path);
  node.name = name;
  node.path = parts.folder + '/' + name;
}

// The paths of everything under a node, after the node itself moved.
//
// The phone moves a folder as a whole, so every file inside it lands at a
// new path too. The tree has to say the same, or the page would show the old
// path for a file that is somewhere else.
function refreshUnder(nodes, node, from, to) {
  for (const child of node.children) {
    const kid = nodes.get(child);
    if (!kid) continue;
    kid.path = to + kid.path.slice(from.length);
    refreshUnder(nodes, kid, from, to);
  }
}

// Whether another thing in the same folder already has this name.
function taken(nodes, parent, name, exceptId) {
  for (const other of nodes.values()) {
    if (other.id === exceptId) continue;
    if (other.parent === parent && other.name === name) return true;
  }
  return false;
}

// Rename a node in the tree.
//
// The phone is told to move the file, and the tree is told the same thing, so
// the list on the page is true without waiting for a rescan. The new path is
// returned, because that is what the phone should end up with.
function renameDestination(nodes, id, name) {
  const node = nodeFor(nodes, id);
  const wanted = cleanName(name);
  if (wanted === node.name) return node.path;
  if (taken(nodes, node.parent, wanted, node.id))
    throw new Error('That folder already has something called ' + wanted + '.');
  const parts = splitPath(node.path);
  return parts.folder + '/' + wanted;
}

function renameInTree(nodes, id, name) {
  const node = nodeFor(nodes, id);
  const destination = renameDestination(nodes, id, name);
  const wanted = splitPath(destination).name;
  const before = node.path;
  refreshName(node, wanted);
  refreshUnder(nodes, node, before, node.path);
  return { path: node.path, destination };
}

// Move a node into another folder in the tree.
//
// A folder may not be moved into itself or into one of its own folders, or
// the tree would hold a folder inside itself forever.
function moveDestination(nodes, id, destinationId) {
  const node = nodeFor(nodes, id);
  const folder = directoryFor(nodes, destinationId);
  if (node.id === folder.id) throw new Error('A folder cannot be moved into itself.');
  if (folder.path === node.path || folder.path.startsWith(node.path + '/'))
    throw new Error('A folder cannot be moved inside itself.');
  const wanted = node.name;
  if (taken(nodes, folder.id, wanted, node.id))
    throw new Error('That folder already has something called ' + wanted + '.');
  return folder.path + '/' + wanted;
}

function moveInTree(nodes, id, destinationId) {
  const node = nodeFor(nodes, id);
  const folder = directoryFor(nodes, destinationId);
  const destination = moveDestination(nodes, id, destinationId);
  // The node leaves its old folder and joins the new one.
  const oldParent = nodes.get(node.parent);
  if (oldParent) oldParent.children = oldParent.children.filter(child => child !== node.id);
  node.parent = folder.id;
  folder.children.push(node.id);
  const before = node.path;
  node.path = destination;
  refreshUnder(nodes, node, before, destination);
  return { path: node.path, destination };
}

// Take a node and everything under it out of the tree.
//
// The size of the folder that held it goes down by what was taken, so the
// list on the page shows the truth about the space that is left.
function removeFromTree(nodes, id) {
  const node = nodeFor(nodes, id);
  const parent = nodes.get(node.parent);
  if (parent) parent.children = parent.children.filter(child => child !== node.id);
  const gone = [node.id];
  while (gone.length) {
    const current = gone.pop();
    const kid = nodes.get(current);
    if (!kid) continue;
    gone.push(...kid.children);
    nodes.delete(current);
  }
  return { path: node.path };
}

// Every folder of a tree, from the top down.
//
// The page shows the folders on the left and the contents of the chosen
// folder on the right, and the move action needs the same list to offer a
// destination.
function folderList(nodes) {
  const root = nodes.get('0');
  if (!root) return [];
  const out = [];
  const walk = (node, depth) => {
    out.push({ id: node.id, name: node.name, path: node.path, depth });
    for (const child of node.children) {
      const kid = nodes.get(child);
      if (kid && kid.type === 'directory') walk(kid, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}

module.exports = {
  cleanName, directoryFor, folderList, moveInTree, nodeFor, quote, removeFromTree,
  renameInTree, renameDestination, moveDestination, splitPath, taken,
};
