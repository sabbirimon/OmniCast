'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

// The popup module talks to the page through a very small part of the DOM:
// it makes an element, sets a class, a text and a few attributes, appends it
// to one container and removes it later. So the test gives it a small stand-in
// rather than pulling in a whole browser.

class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.className = '';
    this.textContent = '';
    this.attributes = {};
    this.hidden = false;
    const names = new Set();
    this.classList = {
      add: (name) => { names.add(name); this.className = [...names].join(' '); },
      remove: (name) => { names.delete(name); this.className = [...names].join(' '); },
      contains: (name) => names.has(name),
      toggle: (name) => {
        if (names.has(name)) names.delete(name);
        else names.add(name);
        this.className = [...names].join(' ');
      },
    };
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }
  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }
  removeChild(node) {
    const index = this.children.indexOf(node);
    if (index >= 0) this.children.splice(index, 1);
    node.parentNode = null;
    return node;
  }
  get firstElementChild() { return this.children[0] || null; }
  get innerHTML() { return this._html || ''; }
  set innerHTML(value) { this._html = value; }
  querySelectorAll() { return []; }
}

function loadPopupModule() {
  const container = new FakeElement('div');
  container.id = 'notice-stack';
  container.hidden = true;
  const created = [];
  const previousDocument = global.document;
  const previousWindow = global.window;
  global.document = {
    getElementById: (id) => (id === 'notice-stack' ? container : null),
    createElement: (tag) => {
      const element = new FakeElement(tag);
      created.push(element);
      return element;
    },
  };
  global.window = {};
  delete require.cache[require.resolve('../src/ui/notice-ui.js')];
  require('../src/ui/notice-ui.js');
  const popup = global.window.omniPopup;
  const restore = () => {
    global.document = previousDocument;
    global.window = previousWindow;
    delete require.cache[require.resolve('../src/ui/notice-ui.js')];
  };
  return { container, created, popup, restore };
}

test('a caution popup carries the caution sign and stays until it is closed', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('This phone does not have that control.', 'caution', 'Unknown command: tile');
    assert.equal(container.children.length, 1);
    const [shown] = container.children;
    assert.equal(shown.className, 'popup popup-caution');
    assert.equal(shown.attributes.role, 'alert');
    assert.equal(shown.attributes['aria-live'], 'assertive');
    // The icon, the message and the technical line are all there.
    const icon = shown.children[0];
    assert.equal(icon.className, 'popup-icon');
    assert.match(icon.innerHTML, /triangle-alert/);
    const body = shown.children[1];
    assert.equal(body.children[0].textContent, 'Not supported');
    assert.equal(body.children[1].textContent, 'This phone does not have that control.');
    assert.equal(body.children[2].textContent, 'Unknown command: tile');
    // And it has a close button.
    assert.equal(shown.children[2].tagName, 'BUTTON');
  } finally { restore(); }
});

test('a failure carries the cross and the assertive sign', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('The mirror engine exited.', 'error');
    const [shown] = container.children;
    assert.equal(shown.className, 'popup popup-error');
    assert.equal(shown.attributes.role, 'alert');
    assert.match(shown.children[0].innerHTML, /circle-x/);
    assert.equal(shown.children[1].children[0].textContent, 'Something went wrong');
  } finally { restore(); }
});

test('a success is polite and carries the check', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('Saved.', 'success');
    const [shown] = container.children;
    assert.equal(shown.className, 'popup popup-success');
    assert.equal(shown.attributes.role, 'status');
    assert.equal(shown.attributes['aria-live'], 'polite');
    assert.match(shown.children[0].innerHTML, /circle-check/);
  } finally { restore(); }
});

test('a message with no kind is still shown', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('A plain note.');
    const [shown] = container.children;
    assert.equal(shown.className, 'popup popup-info');
    assert.match(shown.children[0].innerHTML, /info/);
  } finally { restore(); }
});

test('the newest popup is on top of the stack', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('First.', 'info');
    popup.show('Second.', 'info');
    assert.equal(container.children.length, 2);
    assert.equal(container.children[1].children[1].children[1].textContent, 'Second.');
  } finally { restore(); }
});

test('a burst of failures keeps the newest and drops the oldest', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    for (let index = 0; index < 7; index += 1) popup.show('Failure ' + index, 'error');
    assert.equal(container.children.length, 4);
    assert.equal(container.children[3].children[1].children[1].textContent, 'Failure 6');
  } finally { restore(); }
});

test('closing a popup takes it off the stack', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('Something failed.', 'error');
    const [shown] = container.children;
    popup.dismiss(shown);
    assert.equal(shown.className.includes('closing'), true);
  } finally { restore(); }
});

test('clearing takes every popup away', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('One.', 'error');
    popup.show('Two.', 'error');
    popup.clear();
    assert.equal(container.children.length, 2);
    for (const shown of container.children) assert.equal(shown.className.includes('closing'), true);
  } finally { restore(); }
});

test('the container is hidden until there is something to show', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    assert.equal(container.hidden, true);
    popup.show('A note.', 'info');
    assert.equal(container.hidden, false);
  } finally { restore(); }
});

test('the close button removes its own popup', () => {
  const { container, popup, restore } = loadPopupModule();
  try {
    popup.show('A failure.', 'error');
    const [shown] = container.children;
    const close = shown.children[2];
    assert.equal(close.attributes['aria-label'], 'Close this message');
    close.onclick();
    assert.equal(shown.className.includes('closing'), true);
  } finally { restore(); }
});
