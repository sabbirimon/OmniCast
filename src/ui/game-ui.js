'use strict';

// The game control page of OmniCast.
//
// The page holds the profile of a game: the controller mode, the mapping from
// the controller buttons to the screen, and the macros.
//
// The mapping is applied by the native client, not by this page: the native
// client is the only place that sees a controller button before Android does.
// This page edits the profile, and the profile is written to a table the
// client reads when the mirror starts.

(() => {
  const BUTTONS = [
    ['a', 'A'], ['b', 'B'], ['x', 'X'], ['y', 'Y'],
    ['back', 'Back'], ['guide', 'Guide'], ['start', 'Start'],
    ['left_stick', 'L stick'], ['right_stick', 'R stick'],
    ['left_shoulder', 'LB'], ['right_shoulder', 'RB'],
    ['dpad_up', 'D-pad up'], ['dpad_down', 'D-pad down'],
    ['dpad_left', 'D-pad left'], ['dpad_right', 'D-pad right'],
  ];

  // The Android keys a mapping can send. The list is short on purpose: the
  // keys that matter for a game are the ones a game reads.
  const KEYS = [
    ['back', 'Back'], ['home', 'Home'], ['menu', 'Menu'],
    ['enter', 'Enter'], ['space', 'Space'], ['tab', 'Tab'],
    ['dpad_up', 'D-pad up'], ['dpad_down', 'D-pad down'],
    ['dpad_left', 'D-pad left'], ['dpad_right', 'D-pad right'],
    ['button_a', 'A'], ['button_b', 'B'], ['button_x', 'X'], ['button_y', 'Y'],
    ['volume_up', 'Volume up'], ['volume_down', 'Volume down'],
    ['escape', 'Back'],
  ];

  let profiles = [];
  let current = null;
  // The mapping being edited, and the macro being recorded.
  let editing = null;
  let originalSource;
  let recording = null;

  const page = $('games');

  function say(text, isError) {
    const status = $('game-status');
    status.textContent = text;
    status.classList.toggle('error', Boolean(isError));
  }

  function macroStatus(text, isError) {
    const status = $('game-macro-status');
    status.textContent = text;
    status.classList.toggle('error', Boolean(isError));
  }

  // The profile of the game that is chosen.
  function selected() {
    return profiles.find(profile => profile.package === $('game-package').value) || null;
  }

  async function load() {
    profiles = await window.omni.gameProfiles();
    const select = $('game-package');
    const chosen = select.value;
    select.textContent = '';
    if (!profiles.length) {
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = 'No game yet';
      select.append(empty);
    }
    for (const profile of profiles) {
      const option = document.createElement('option');
      option.value = profile.package;
      option.textContent = profile.name || profile.package;
      select.append(option);
    }
    if (chosen && profiles.some(profile => profile.package === chosen)) select.value = chosen;
    render();
  }

  function render() {
    const profile = selected();
    current = profile;
    $('game-name').value = profile?.name || '';
    $('game-gamepad').value = profile?.gamepad || 'off';
    $('game-export').disabled = !profile;
    $('game-remove').disabled = !profile;
    $('game-map-open').disabled = !profile;
    $('game-macro-open').disabled = !profile;
    renderMapping();
    renderMacros();
  }

  // The rules of the profile, ready to be shown.
  function rules() {
    return current?.mapping || [];
  }

  function describeRule(rule) {
    if (rule.action === 'touch') {
      return 'Tap at ' + Math.round(rule.x * 100) + '%, ' + Math.round(rule.y * 100) + '%';
    }
    if (rule.action === 'swipe') {
      return 'Swipe from ' + Math.round(rule.x * 100) + '%, ' + Math.round(rule.y * 100)
        + '% to ' + Math.round(rule.toX * 100) + '%, ' + Math.round(rule.toY * 100)
        + '% over ' + rule.duration + ' ms';
    }
    if (rule.action === 'key') {
      const key = KEYS.find(entry => entry[0] === rule.key);
      return 'Key ' + (key ? key[1] : rule.key);
    }
    if (rule.action === 'macro') {
      const macro = (current?.macros || []).find(entry => entry.id === rule.macro);
      return 'Macro ' + (macro?.name || 'untitled') + ' (' + (rule.macro?.length || 0) + ' steps)';
    }
    if (rule.action === 'axis') {
      return 'Axis ' + (rule.axis || '') + (rule.invert ? ' (inverted)' : '');
    }
    return 'Unknown';
  }

  function buttonLabel(source) {
    return BUTTONS.find(entry => entry[0] === source)?.[1] || source;
  }

  function renderMapping() {
    const list = $('game-mapping-list');
    list.textContent = '';
    if (!current) {
      const note = document.createElement('p');
      note.className = 'capture-note';
      note.textContent = 'Add a game to give it its own mapping.';
      list.append(note);
      return;
    }
    const entries = rules();
    if (!entries.length) {
      const note = document.createElement('p');
      note.className = 'capture-note';
      note.textContent = 'No button is mapped yet. Every button reaches the game.';
      list.append(note);
      return;
    }
    const table = document.createElement('table');
    table.className = 'game-mapping-table';
    const head = document.createElement('tr');
    for (const title of ['Button', 'What it does', '']) {
      const cell = document.createElement('th');
      cell.textContent = title;
      head.append(cell);
    }
    table.append(head);
    for (const rule of entries) {
      const row = document.createElement('tr');
      const button = document.createElement('td');
      button.textContent = buttonLabel(rule.source);
      const what = document.createElement('td');
      what.textContent = describeRule(rule);
      const actions = document.createElement('td');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => openMapping(rule));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'link';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => removeRule(rule));
      actions.append(edit, remove);
      row.append(button, what, actions);
      table.append(row);
    }
    list.append(table);
  }

  function renderMacros() {
    const list = $('game-macro-list');
    list.textContent = '';
    if (!current) return;
    const entries = current.macros || [];
    if (!entries.length) {
      const note = document.createElement('p');
      note.className = 'capture-note';
      note.textContent = 'No macro is recorded yet.';
      list.append(note);
      return;
    }
    const table = document.createElement('table');
    table.className = 'game-mapping-table';
    const head = document.createElement('tr');
    for (const title of ['Macro', 'Steps', '']) {
      const cell = document.createElement('th');
      cell.textContent = title;
      head.append(cell);
    }
    table.append(head);
    for (const macro of entries) {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = macro.name || 'Untitled';
      const count = document.createElement('td');
      count.textContent = (macro.steps || []).length;
      const actions = document.createElement('td');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => openMacro(macro));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'link';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => removeMacro(macro));
      actions.append(edit, remove);
      row.append(name, count, actions);
      table.append(row);
    }
    list.append(table);
  }

  // The mapping editor.
  function openMapping(rule) {
    if (!current) return;
    originalSource = rule?.source;
    editing = rule ? { ...rule } : { source: BUTTONS[0][0], action: 'touch', x: 0.5, y: 0.5 };

    const buttons = $('game-map-button');
    buttons.textContent = '';
    for (const [value, label] of BUTTONS) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      buttons.append(option);
    }
    buttons.value = editing.source;
    $('game-map-action').value = editing.action;
    $('game-map-duration').value = editing.duration || 250;
    $('game-map-delete').hidden = !rule;

    const keys = $('game-map-key');
    keys.textContent = '';
    for (const [value, label] of KEYS) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      keys.append(option);
    }
    keys.value = editing.key || 'back';

    const macros = $('game-map-macro');
    macros.textContent = '';
    for (const macro of current.macros || []) {
      const option = document.createElement('option');
      option.value = macro.id;
      option.textContent = macro.name || 'Untitled';
      macros.append(option);
    }
    if (!macros.options.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No macro yet';
      macros.append(option);
    }
    macros.value = editing.macro?.id || macros.options[0]?.value || '';

    showAction();
    paintTouch();
    paintSwipe();
    $('game-map-dialog').showModal();
  }

  function showAction() {
    const action = $('game-map-action').value;
    $('game-map-touch').hidden = action !== 'touch';
    $('game-map-swipe').hidden = action !== 'swipe';
    $('game-map-key-panel').hidden = action !== 'key';
    $('game-map-macro-panel').hidden = action !== 'macro';
  }

  // The position of a touch, in the pad.
  function paintTouch() {
    const marker = $('game-map-marker');
    if (typeof editing?.x !== 'number' || typeof editing?.y !== 'number') {
      marker.hidden = true;
      $('game-map-readout').textContent = 'No position yet';
      return;
    }
    marker.hidden = false;
    marker.style.left = editing.x * 100 + '%';
    marker.style.top = editing.y * 100 + '%';
    $('game-map-readout').textContent =
      Math.round(editing.x * 100) + '%, ' + Math.round(editing.y * 100) + '%';
  }

  function paintSwipe() {
    const from = $('game-map-marker-from');
    const to = $('game-map-marker-to');
    const hasFrom = typeof editing?.x === 'number' && typeof editing?.y === 'number';
    const hasTo = typeof editing?.toX === 'number' && typeof editing?.toY === 'number';
    from.hidden = !hasFrom;
    to.hidden = !hasTo;
    if (hasFrom) {
      from.style.left = editing.x * 100 + '%';
      from.style.top = editing.y * 100 + '%';
    }
    if (hasTo) {
      to.style.left = editing.toX * 100 + '%';
      to.style.top = editing.toY * 100 + '%';
    }
  }

  // The place of a tap in the pad, as a share of the pad.
  function place(pad, event) {
    const box = pad.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    return { x, y };
  }

  function bindPad(id, onPlace) {
    const pad = $(id);
    pad.addEventListener('click', event => {
      const point = place(pad, event);
      if (point) onPlace(point);
    });
  }

  bindPad('game-map-pad', point => {
    editing.x = point.x;
    editing.y = point.y;
    paintTouch();
  });

  bindPad('game-map-pad-swipe', point => {
    // The first tap is the start, the second is the end. A third tap starts
    // over, because a swipe that is half placed is easier to fix than to
    // abandon.
    if (typeof editing?.toX !== 'number' || editing.swipeDone) {
      editing.x = point.x;
      editing.y = point.y;
      editing.toX = undefined;
      editing.toY = undefined;
      editing.swipeDone = false;
    } else {
      editing.toX = point.x;
      editing.toY = point.y;
      editing.swipeDone = true;
    }
    paintSwipe();
  });

  $('game-map-pad-clear').addEventListener('click', () => {
    editing.x = undefined;
    editing.y = undefined;
    paintTouch();
  });

  $('game-map-swipe-reset').addEventListener('click', () => {
    editing.x = undefined;
    editing.y = undefined;
    editing.toX = undefined;
    editing.toY = undefined;
    editing.swipeDone = false;
    paintSwipe();
  });

  $('game-map-action').addEventListener('change', showAction);

  $('game-map-delete').addEventListener('click', async () => {
    if (!editing) return;
    await removeRule(editing);
    $('game-map-dialog').close();
  });

  $('game-map-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!current) return;

    const rule = {
      source: $('game-map-button').value,
      action: $('game-map-action').value,
    };

    if (rule.action === 'touch') {
      if (typeof editing.x !== 'number' || typeof editing.y !== 'number') {
        say('Choose where the tap goes on the picture.', true);
        return;
      }
      rule.x = editing.x;
      rule.y = editing.y;
    } else if (rule.action === 'swipe') {
      if (typeof editing.x !== 'number' || typeof editing.toX !== 'number') {
        say('Choose where the swipe starts and where it ends.', true);
        return;
      }
      rule.x = editing.x;
      rule.y = editing.y;
      rule.toX = editing.toX;
      rule.toY = editing.toY;
      rule.duration = Math.min(10000, Math.max(0, Number($('game-map-duration').value) || 0));
    } else if (rule.action === 'key') {
      rule.key = $('game-map-key').value;
    } else if (rule.action === 'macro') {
      const macro = (current.macros || []).find(entry => entry.id === $('game-map-macro').value);
      if (!macro) {
        say('Record a macro first, then bind it to this button.', true);
        return;
      }
      rule.macro = macro.steps;
    }

    const mapping = rules().filter(entry => entry.source !== rule.source && entry.source !== originalSource);
    mapping.push(rule);

    try {
      await window.omni.gameProfileChange(current.package, { mapping });
      await load();
      say('The mapping of ' + (current.name || current.package) + ' is saved.');
    } catch (error) {
      say(error.message, true);
      return;
    }
    $('game-map-dialog').close();
  });

  async function removeRule(rule) {
    if (!current || !rule) return;
    const mapping = rules().filter(entry => entry.source !== rule.source);
    try {
      await window.omni.gameProfileChange(current.package, { mapping });
      await load();
      say('The mapping is removed.');
    } catch (error) {
      say(error.message, true);
    }
  }

  // The macro recorder.
  function openMacro(macro) {
    if (!current) return;
    recording = macro
      ? { id: macro.id, name: macro.name, steps: macro.steps.map(step => ({ ...step })) }
      : { name: '', steps: [] };
    $('game-macro-name').value = recording.name;
    $('game-macro-delete').hidden = !macro;
    paintSteps();
    macroStatus('');
    $('game-macro-dialog').showModal();
  }

  function paintSteps() {
    const list = $('game-macro-steps');
    const marker = $('game-macro-marker');
    list.textContent = '';
    if (!recording) return;
    if (!recording.steps.length) {
      marker.hidden = true;
      const item = document.createElement('li');
      item.className = 'capture-note';
      item.textContent = 'Nothing recorded yet.';
      list.append(item);
      return;
    }
    recording.steps.forEach((step, index) => {
      const item = document.createElement('li');
      let text = '';
      if (step.action === 'touch') {
        text = 'Tap at ' + Math.round(step.x * 100) + '%, ' + Math.round(step.y * 100) + '%';
      } else if (step.action === 'key') {
        const key = KEYS.find(entry => entry[0] === step.key);
        text = 'Key ' + (key ? key[1] : step.key);
      }
      if (step.waitMs) text += ' after ' + step.waitMs + ' ms';
      item.textContent = text;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'link';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => {
        recording.steps.splice(index, 1);
        paintSteps();
      });
      item.append(remove);
      list.append(item);
    });
    // The marker shows the last tap, so the user sees where it landed.
    const last = recording.steps[recording.steps.length - 1];
    if (last?.action === 'touch') {
      marker.hidden = false;
      marker.style.left = last.x * 100 + '%';
      marker.style.top = last.y * 100 + '%';
    } else {
      marker.hidden = true;
    }
  }

  $('game-macro-clear').addEventListener('click', () => {
    if (!recording) return;
    recording.steps = [];
    paintSteps();
  });

  async function removeMacro(macro) {
    if (!current || !macro) return;
    const macros = (current.macros || []).filter(entry => entry.id !== macro.id);
    try {
      await window.omni.gameProfileChange(current.package, { macros });
      await load();
      say('The macro is deleted.');
      if ($('game-macro-dialog').open) $('game-macro-dialog').close();
    } catch (error) {
      if ($('game-macro-dialog').open) macroStatus(error.message, true);
      else say(error.message, true);
    }
  }
  $('game-macro-delete').addEventListener('click', () => removeMacro(recording));

  $('game-macro-save').addEventListener('click', async () => {
    if (!current || !recording) return;
    if (!recording.steps.length) {
      macroStatus('Record something before saving the macro.', true);
      return;
    }
    const macro = {
      id: recording.id || 'macro-' + Date.now(),
      name: $('game-macro-name').value.trim() || 'Macro',
      steps: recording.steps,
    };
    const macros = (current.macros || []).filter(entry => entry.id !== macro.id);
    macros.push(macro);
    try {
      await window.omni.gameProfileChange(current.package, { macros });
      await load();
      macroStatus('The macro is saved.');
      $('game-macro-dialog').close();
    } catch (error) {
      macroStatus(error.message, true);
    }
  });

  // The recording of a macro.
  //
  // The steps come from the actions the user performs while the recording
  // runs. The pad below the list is where they happen: a tap on it is a tap
  // on the phone screen, and a key pressed there is a key to the game.
  //
  // The wait of a step is the idle time since the step before it, so a macro
  // replays at the speed it was made.
  let listening = false;
  let lastStep = 0;

  function record(action) {
    if (!listening || !recording) return;
    const now = performance.now();
    const waitMs = recording.steps.length
      ? Math.max(0, Math.min(30000, Math.round(now - lastStep)))
      : 0;
    recording.steps.push({ ...action, waitMs });
    lastStep = now;
    if (recording.steps.length >= 256) {
      listening = false;
      $('game-macro-record').disabled = false;
      $('game-macro-stop').disabled = true;
      macroStatus('The macro is full: 256 steps is the limit.');
    }
    paintSteps();
  }

  $('game-macro-record').addEventListener('click', () => {
    if (!recording) return;
    if (!listening) {
      recording.steps = [];
      lastStep = performance.now();
      listening = true;
      $('game-macro-record').disabled = true;
      $('game-macro-stop').disabled = false;
      macroStatus('Recording. Tap the pad, or use the keys below it.');
      paintSteps();
    }
  });

  $('game-macro-stop').addEventListener('click', () => {
    listening = false;
    $('game-macro-record').disabled = false;
    $('game-macro-stop').disabled = true;
    macroStatus('Recording stopped. ' + (recording?.steps.length || 0) + ' step(s).');
  });

  // The pad the macro is recorded on.
  const macroPad = $('game-macro-pad');
  macroPad.addEventListener('click', event => {
    const box = macroPad.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    record({ action: 'touch', x, y });
  });

  // The keys the macro can hold.
  const macroKeys = $('game-macro-keys');
  for (const [value, label] of KEYS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary';
    button.textContent = label;
    button.addEventListener('click', () => record({ action: 'key', key: value }));
    macroKeys.append(button);
  }

  // The page itself.
  $('game-package').addEventListener('change', render);
  $('game-hid').onclick = () => window.omniHid.open(null, current?.package);
  $('game-map-open').addEventListener('click', () => openMapping(null));
  $('game-macro-open').addEventListener('click', () => openMacro(null));

  $('game-name').addEventListener('change', async () => {
    if (!current) return;
    const name = $('game-name').value.trim() || current.package;
    try {
      await window.omni.gameProfileChange(current.package, { name });
      await load();
    } catch (error) {
      say(error.message, true);
    }
  });

  $('game-gamepad').addEventListener('change', async () => {
    if (!current) return;
    try {
      await window.omni.gameProfileChange(current.package, { gamepad: $('game-gamepad').value });
      await load();
      say('The controller mode is saved.');
    } catch (error) {
      say(error.message, true);
    }
  });

  $('game-add').addEventListener('click', async () => {
    const name = await requestValue('Android package name', 'Add game');
    if (!name) return;
    const packageName = name.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(packageName)) {
      say('That is not an Android package name.', true);
      return;
    }
    try {
      await window.omni.gameProfile(packageName);
      await load();
      $('game-package').value = packageName;
      render();
      say('The profile of ' + packageName + ' is ready.');
    } catch (error) {
      say(error.message, true);
    }
  });

  $('game-remove').addEventListener('click', async () => {
    if (!current) return;
    if (!confirm('Delete the profile of ' + (current.name || current.package) + '?')) return;
    try {
      await window.omni.gameProfileRemove(current.package);
      await load();
      say('The profile is deleted.');
    } catch (error) {
      say(error.message, true);
    }
  });

  $('game-export').addEventListener('click', async () => {
    if (!current) return;
    try {
      const data = await window.omni.gameProfileExport(current.package);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = (current.name || current.package).replace(/[^A-Za-z0-9._-]/g, '_') + '.json';
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      say(error.message, true);
    }
  });

  $('game-import').addEventListener('click', async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        await window.omni.gameProfileImport(data);
        await load();
        say('The profile is imported.');
      } catch (error) {
        say(error.message, true);
      }
    });
    input.click();
  });

  let visible = false;
  // Reload when Settings opens. Game control is a section of Settings now, so
  // the check is for the page that holds it. Device polls must not reset an
  // edit, which is why this only reloads on the way in.
  document.addEventListener('omni-selection', () => {
    if (currentPage === 'settings' && !visible) void load().catch(error => say(error.message, true));
    visible = currentPage === 'settings';
  });
})();
