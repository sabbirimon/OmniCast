'use strict';

// The layout of the source cards in the external display dialog.
//
// The radio button and the text sat side by side, but the radio was given the
// full width of the card, so the text was squeezed into a narrow column and
// wrapped to many lines. The width came from the rule that styles text
// inputs, which matched the radio because a radio is not a checkbox.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf8');

const rule = (selector) => {
  // The last rule for a selector is the one the cascade uses, so a selector
  // that is written twice is read from its last place.
  let found = '';
  let from = 0;
  for (;;) {
    const index = css.indexOf(selector + '{', from);
    if (index < 0) break;
    const start = css.indexOf('{', index);
    let depth = 0;
    let end = start;
    for (let i = start; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    found = css.slice(index, end + 1);
    from = end + 1;
  }
  return found;
};

test('the text input rule does not match a radio button', () => {
  // A radio that is given width:100% takes the whole row, and the text that
  // belongs beside it is left with whatever is left over.
  const textInputs = rule('select,input:not([type=checkbox]):not([type=radio]):not([type=range])');
  assert.ok(textInputs, 'the rule that styles the text inputs is gone');
  assert.ok(textInputs.includes('width:100%'), 'the text inputs are no longer full width');
});

test('no rule gives a radio button the full width of its row', () => {
  // Any rule that matches a radio and sets width:100% is the same defect.
  for (const selector of ['input:not([type=checkbox])', 'input[type=radio]', 'input:not([type=checkbox]):not([type=radio])']) {
    const found = rule(selector);
    if (found && found.includes('width:100%')) {
      assert.fail('the rule ' + selector + ' gives a radio button the full width of the row');
    }
  }
});

test('the radio beside the source text keeps its own size', () => {
  const head = rule('.source-head input');
  assert.ok(head, 'the radio in the source card is not styled');
  assert.ok(head.includes('flex:0 0 auto'), 'the radio is allowed to grow and take the row');
});

test('the text of the source card takes the rest of the row', () => {
  const span = rule('.source-head span');
  assert.ok(span, 'the text of the source card is not styled');
  assert.ok(span.includes('flex:1 1 auto'), 'the text does not take the rest of the row');
  assert.ok(span.includes('min-width:0'), 'the text cannot shrink below its content');
});

test('the wide dialog scrolls inside itself', () => {
  // A dialog that is taller than the screen has to scroll inside itself.
  // Without this the content spills out and the page grows a scrollbar.
  const wide = rule('.wide-dialog');
  assert.ok(wide, 'the wide dialog is not styled');
  assert.ok(wide.includes('overflow:auto'), 'the wide dialog does not scroll inside itself');
});
