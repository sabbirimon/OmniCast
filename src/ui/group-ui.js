'use strict';

(() => {
  const page = $('groups');
  let recording = false,
    playing = false,
    cancelReplay = false,
    steps = [],
    lastStep = 0;
  const screen = $('group-screen');
  screen.tabIndex = 0;
  let selectedKeys = new Map();
  let leader = '';
  let busy = false;
  let binding = '';
  let pointer;
  let lastShape;
  let previewVersion = 0;
  let pendingPreview;
  let previewUrl;
  let displayed = '';
  let wasVisible = false;
  let live;
  const sampler = document.createElement('canvas');
  sampler.width = sampler.height = 16;
  const sampleContext = sampler.getContext('2d', { alpha: false, willReadFrequently: true });
  const handoff = createWallHandoff({
    check: key => window.omni.checkDisplay(key),
    sampleLatest: sampleLiveScreen,
    show: (key, hint) => live?.tiles.get(key)?.setScreenHint(hint),
  });
  function sampleLiveScreen(key) {
    const tile = live?.tiles.get(key);
    if (!tile?.frameChanged || tile.message !== 'Live' || !sampleContext) return;
    tile.frameChanged = false;
    const { width, height } = tile.canvas;
    // Status and navigation bars can stay visible around a blacked-out app.
    try {
      sampleContext.drawImage(tile.canvas, width * 0.08, height * 0.1, width * 0.84, height * 0.8, 0, 0, 16, 16);
      handoff.observe(key, darkWallSample(sampleContext.getImageData(0, 0, 16, 16).data));
    } catch {
      handoff.clear(key);
    }
  }
  let wallVersion = 0;
  let wallShape;
  let wallLoading = false;
  let wallDefaults;
  let startTimer;
  function scheduleLive() {
    clearTimeout(startTimer);
    if (!selectedKeys.size || state.groupMirror) return;
    startTimer = setTimeout(() => {
      if (currentPage === 'groups' && !live && !$('wall-live').disabled) $('wall-live').click();
    }, 300);
  }
  const wallUrls = new Set();
  function clearWall() {
    wallVersion++;
    wallLoading = false;
    for (const url of wallUrls) URL.revokeObjectURL(url);
    wallUrls.clear();
    $('wall-grid').replaceChildren();
  }
  function setColumns() {
    const columns =
      Number($('wall-columns').value) || Math.min(4, Math.max(1, Math.ceil(Math.sqrt(selectedKeys.size))));
    $('wall-grid').style.gridTemplateColumns = 'repeat(' + columns + ', minmax(0,1fr))';
  }
  $('wall-columns').onchange = setColumns;
  const wallPanel = page.querySelector('.group-wall');
  const deviceNav = $('android-nav');
  const groupNav = deviceNav.cloneNode(true);
  groupNav.id = 'group-android-nav';
  groupNav.setAttribute('aria-label', 'Selected Android phone navigation');
  for (const button of groupNav.querySelectorAll('button')) {
    button.dataset.groupKey = button.dataset.key;
    delete button.dataset.key;
    button.title += ' · selected phones';
    button.setAttribute('aria-label', button.title);
  }
  deviceNav.after(groupNav);
  let focusedKey;
  function focusScreen(key) {
    focusedKey = key;
    wallPanel.classList.toggle('focused-screen', Boolean(key));
    $('wall-overview').hidden = !key;
    for (const [k, t] of live?.tiles || []) t.card.classList.toggle('focused', k === key);
  }
  function fullScreen(key) {
    if (document.fullscreenElement === wallPanel) {
      if (key) return focusScreen(key);
      return document.exitFullscreen();
    }
    wallPanel.requestFullscreen().then(() => focusScreen(key)).catch((e) => {
      focusScreen();
      showNotice(e.message, 'error');
    });
  }
  document.addEventListener('fullscreenchange', () => {
    const full = document.fullscreenElement === wallPanel;
    $('wall-full').textContent = full ? 'Exit full screen' : 'Full screen';
    if (full) wallPanel.append(groupNav);
    else {
      deviceNav.after(groupNav);
      focusScreen();
    }
  });
  $('wall-full').onclick = () => fullScreen();
  $('wall-overview').onclick = () => focusScreen();
  $('group-full').onclick = () => {
    fullScreen(leader);
    if (!live) $('wall-live').click();
  };
  function endLive(session) {
    if (live !== session) return;
    handoff.reset();
    live = undefined;
    if (focusedKey && document.fullscreenElement === wallPanel) void document.exitFullscreen();
    clearInterval(session.timer);
    for (const tile of session.tiles.values()) if (tile.decoder?.state !== 'closed') tile.decoder?.close();
    clearWall();
    lastShape = undefined;
    wallShape = undefined;
    render();
  }
  async function stopLive() {
    const session = live;
    if (!session) return;
    endLive(session);
    await invoke(window.omni.wallStop());
  }
  function addScreenTools(host, key) {
    const row = document.createElement('div');
    row.className = 'action-row tile-screen-tools';
    const note = document.createElement('span');
    note.className = 'wall-handoff';
    note.setAttribute('role', 'status');
    note.hidden = true;
    row.append(note);
    function addButton(text, open) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link';
      button.textContent = text;
      button.setAttribute('aria-label', text + ' · ' + label(key));
      button.onclick = () => open(key);
      row.append(button);
      return button;
    }
    const talkBack = addButton('Start TalkBack', showTalkBack);
    addButton('Check screen', showDisplayCheck);
    host.append(row);
    return hint => {
      note.textContent = hint === 'protected' ? 'Android protects this screen. The next shareable screen appears here automatically.'
        : hint === 'dark' ? 'Screen is dark' : '';
      note.hidden = !hint;
      talkBack.textContent = hint ? 'Listen with TalkBack' : 'Start TalkBack';
      talkBack.setAttribute('aria-label', talkBack.textContent + ' · ' + label(key));
    };
  }
  function liveTile(session, key, index) {
    const card = document.createElement('figure'),
      canvas = document.createElement('canvas');
    const title = document.createElement('figcaption'),
      status = document.createElement('small');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Control ' + label(key));
    title.textContent = index + 1 + ' · ' + label(key);
    status.textContent = 'Opening…';
    const expand = document.createElement('button');
    expand.className = 'link tile-expand';
    expand.textContent = 'Full screen';
    expand.setAttribute('aria-label', 'Full screen · ' + label(key));
    expand.onclick = () => fullScreen(key);
    title.append(' ', expand);
    card.classList.toggle('focused', key === focusedKey);
    const navigation = document.createElement('div');
    navigation.className = 'tile-navigation';
    for (const [action, text] of [['back','Back'],['home','Home'],['recents','Recents'],['wake','Wake']]) {
      const button = document.createElement('button');
      button.className = 'button secondary';
      button.textContent = text;
      button.title = text + ' · follows Sync touch to group';
      button.onclick = () => send({ type: 'key', key: action }, text, $('wall-sync').checked ? [...selectedKeys.keys()] : [key]);
      navigation.append(button);
    }
    const closeApps = document.createElement('button');
    closeApps.type = 'button';
    closeApps.className = 'button secondary';
    closeApps.textContent = 'Close apps on this phone';
    closeApps.title = 'Clear visible recent apps on ' + label(key) + ' only';
    closeApps.setAttribute('aria-label', closeApps.title);
    closeApps.onclick = () => send({ type: 'key', key: 'clearRecents' }, 'Clear Recents', [key], false);
    navigation.append(closeApps);
    card.append(title, canvas);
    const setScreenHint = addScreenTools(card, key);
    card.append(status, navigation);
    $('wall-grid').append(card);
    const tile = { card, canvas, setScreenHint, status, count: 0, bytes: 0, message: 'Opening…', battery: null };
    session.tiles.set(key, tile);
    function touch(type, event) {
      const r = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)),
        y = Math.max(0, Math.min(1, (event.clientY - r.top) / r.height));
      window.omni.wallInput(session.id, key, $('wall-sync').checked, type, x, y);
    }
    canvas.title = 'Right-click for Back. Shift–right-click sends a mouse click to the Android app.';
    canvas.oncontextmenu = async (event) => {
      event.preventDefault();
      if (busy || playing || session.pointer || tile.decoder?.state !== 'configured') return;
      canvas.focus({ preventScroll: true });
      const sync = $('wall-sync').checked;
      if (!event.shiftKey) return send({ type: 'key', key: 'back' }, 'Back', sync ? [...selectedKeys.keys()] : [key]);
      const r = canvas.getBoundingClientRect();
      const unit = value => Math.max(0, Math.min(1, value));
      const reply = await invoke(window.omni.wallSecondary(session.id, key, sync,
        unit((event.clientX - r.left) / r.width), unit((event.clientY - r.top) / r.height)));
      if (reply) renderResults(reply.result, 'Secondary click');
    };
    canvas.onauxclick = event => {
      if (event.button !== 1) return;
      event.preventDefault();
      if (!busy && !playing && !session.pointer && tile.decoder?.state === 'configured')
        void send({ type: 'key', key: 'home' }, 'Home', $('wall-sync').checked ? [...selectedKeys.keys()] : [key]);
    };
    canvas.ondblclick = event => {
      if (event.button !== 0 || !event.shiftKey || !state.settings?.wallZoomGesture) return;
      event.preventDefault();
      if (document.fullscreenElement === wallPanel && focusedKey === key) void document.exitFullscreen();
      else fullScreen(key);
    };
    canvas.onpointerdown = (event) => {
      if (event.button === 0 && event.shiftKey && state.settings?.wallZoomGesture) return;
      if (event.button === 1) event.preventDefault();
      if (state.platform === 'darwin' && event.ctrlKey && event.pointerType === 'mouse') return;
      if (busy || playing || tile.decoder?.state !== 'configured' || session.pointer || event.button !== 0 || !event.isPrimary) return;
      const r = canvas.getBoundingClientRect();
      session.start = {
        x: (event.clientX - r.left) / r.width,
        y: (event.clientY - r.top) / r.height,
        time: performance.now(),
      };
      session.pointer = [key, event.pointerId];
      canvas.focus();
      canvas.setPointerCapture(event.pointerId);
      touch('down', event);
    };
    canvas.onpointermove = (event) => {
      if (session.pointer?.[0] === key && session.pointer[1] === event.pointerId) touch('move', event);
    };
    function release(event) {
      if (session.pointer?.[0] !== key || session.pointer[1] !== event.pointerId) return;
      if (event.type === 'pointerup' && recording) {
        const r = canvas.getBoundingClientRect();
        recorded({
          type: 'gesture',
          x: session.start.x,
          y: session.start.y,
          endX: Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)),
          endY: Math.max(0, Math.min(1, (event.clientY - r.top) / r.height)),
          ms: Math.min(5000, Math.round(performance.now() - session.start.time)),
        });
      }
      session.pointer = null;
      touch(event.type === 'pointerup' ? 'up' : 'cancel', event);
    }
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = release;
    canvas.onkeydown = (event) => {
      if (busy || playing || !tile.count || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
          (event.key === 'Escape' && document.fullscreenElement)) return;
      const keys = $('wall-sync').checked ? [...selectedKeys.keys()] : [key];
      const pos = mapping()[event.key.toUpperCase()];
      if (pos) {
        event.preventDefault();
        if (!event.repeat && !playing) void send({ type: 'gesture', ...pos, endX: pos.x, endY: pos.y, ms: 0 }, 'Mapped tap', keys);
        return;
      }
      const action = {
        Backspace: 'delete',
        Enter: 'enter',
        Escape: 'back',
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowDown: 'down',
        ArrowUp: 'up',
        Tab: 'tab',
      }[event.key];
      if (event.key === 'Tab' && event.shiftKey) return;
      if (action || Array.from(event.key).length === 1) {
        event.preventDefault();
        invoke(window.omni.wallKeyboard(session.id, keys, action || 'text', action ? '' : event.key));
      }
    };
    canvas.onwheel = (event) => {
      event.preventDefault();
      if (busy || playing || !tile.count) return;
      window.omni.wallScroll(
        session.id,
        key,
        $('wall-sync').checked,
        Math.sign(-event.deltaX),
        Math.sign(-event.deltaY),
        Math.min(1, Math.max(0, event.offsetX / canvas.clientWidth)),
        Math.min(1, Math.max(0, event.offsetY / canvas.clientHeight)),
      );
    };
  }
  window.omni.onWallEvent((event) => {
    if (event.id !== live?.id) return;
    const tile = live.tiles.get(event.key);
    if (!tile) return;
    if (event.type === 'status') {
      tile.message = event.message;
      tile.status.textContent = event.message;
      if (event.message !== 'Live') handoff.clear(event.key);
      return;
    }
    if (event.type === 'size') {
      handoff.clear(event.key);
      tile.frameChanged = false;
      tile.canvas.style.setProperty('--frame-ratio', event.width / event.height);
      tile.canvas.width = event.width;
      tile.canvas.height = event.height;
      if (tile.decoder && tile.decoder.state !== 'closed') tile.decoder.close();
      const ctx = tile.canvas.getContext('2d', { alpha: false });
      const decoder = new VideoDecoder({
        output(frame) {
          try {
            if (live?.id !== event.id || tile.decoder !== decoder) return;
            ctx.drawImage(frame, 0, 0, tile.canvas.width, tile.canvas.height);
            tile.count++;
            tile.frameChanged = true;
          } finally {
            frame.close();
          }
        },
        error(e) {
          if (live?.id !== event.id || tile.decoder !== decoder) return;
          handoff.clear(event.key);
          tile.message = 'Decoder: ' + e.message;
          tile.status.textContent = tile.message;
        },
      });
      tile.decoder = decoder;
      tile.decoder.configure({ codec: 'avc1.42E01E', optimizeForLatency: true });
      return;
    }
    if (event.type === 'frame') {
      try {
        if (tile.decoder?.state === 'configured') {
          if (tile.decoder.decodeQueueSize > 4) tile.skip = true;
          if (event.keyframe) tile.skip = false;
          if (!tile.skip)
            tile.decoder.decode(
              new EncodedVideoChunk({
                type: event.keyframe ? 'key' : 'delta',
                timestamp: event.time,
                data: event.data,
              }),
            );
          tile.bytes += event.data.byteLength;
        }
      } catch (e) {
        handoff.clear(event.key);
        tile.message = e.message;
      } finally {
        window.omni.wallAck(event.id, event.key);
      }
    }
  });
  $('wall-live').onclick = async () => {
    clearTimeout(startTimer);
    if (live) return stopLive();
    if (!window.VideoDecoder || !(await VideoDecoder.isConfigSupported({ codec: 'avc1.42E01E' })).supported) {
      return showNotice('H.264 decoding is unavailable. Use Open tiled windows.', 'caution');
    }
    if (live || currentPage !== 'groups' || state.groupMirror || !selectedKeys.size) return;
    clearWall();
    const session = { id: crypto.randomUUID(), tiles: new Map(), ticks: 0 };
    live = session;
    const keys = [...selectedKeys.keys()];
    keys.forEach((key, index) => liveTile(session, key, index));
    async function health() {
      const reply = await window.omni.groupHealth(keys).catch(() => null);
      if (live !== session) return;
      for (const r of reply?.result || []) if (r.ok) session.tiles.get(r.key).battery = r.value;
    }
    session.timer = setInterval(() => {
      if (++session.ticks % 30 === 0) void health();
      for (const [key, t] of session.tiles) {
        sampleLiveScreen(key);
        if (t.message === 'Live')
          t.status.textContent =
            t.count +
            ' fps · ' +
            Math.round((t.bytes * 8) / 1000) +
            ' kb/s' +
            (t.battery === null ? '' : ' · ' + t.battery + '% battery');
        t.count = 0;
        t.bytes = 0;
      }
      handoff.tick();
    }, 1000);
    void health();
    render();
    $('wall-status').textContent = 'Opening live screens…';
    const reply = await invoke(window.omni.wallStart(session.id, keys, $('wall-quality').value));
    if (live !== session) return;
    if (!reply || !reply.result.some((r) => r.ok)) {
      endLive(session);
      $('wall-status').textContent =
        reply?.result.map((r) => label(r.key) + ' · ' + r.error).join(' / ') || 'Could not start live wall.';
    } else
      $('wall-status').textContent =
        reply.result.filter((r) => r.ok).length +
        ' of ' +
        keys.length +
        ' live · Click or drag inside a screen to control it.';
  };
  $('group-show-live').onclick = () => {
    page.querySelector('.group-wall').scrollIntoView({ block: 'start' });
    if (!live) $('wall-live').click();
  };
  function markers() {
    $('group-markers').replaceChildren();
    if (!leader || screen.hidden) return;
    for (const [key, pos] of Object.entries(mapping())) {
      const dot = document.createElement('span');
      dot.textContent = key;
      dot.style.left = 100 * pos.x + '%';
      dot.style.top = 100 * pos.y + '%';
      $('group-markers').append(dot);
    }
  }
  $('wall-refresh').onclick = async () => {
    clearWall();
    const version = wallVersion;
    const keys = [...selectedKeys.keys()];
    const wall = $('wall-grid');
    let next = 0,
      ready = 0;
    wallLoading = true;
    $('wall-refresh').disabled = true;
    $('wall-status').textContent = 'Reading selected screens…';
    const cards = keys.map((key) => {
      const card = document.createElement('figure');
      const title = document.createElement('figcaption');
      title.textContent = label(key);
      card.append(title);
      addScreenTools(card, key);
      wall.append(card);
      return card;
    });
    async function worker() {
      while (version === wallVersion && next < keys.length) {
        const i = next++;
        try {
          const reply = await window.omni.groupPreview(keys[i]);
          if (version !== wallVersion) return;
          if (!reply.ok) throw new Error(reply.error);
          const img = document.createElement('img');
          img.alt = label(keys[i]) + ' screen';
          img.src = URL.createObjectURL(new Blob([reply.result], { type: 'image/jpeg' }));
          wallUrls.add(img.src);
          cards[i].prepend(img);
          ready++;
        } catch (error) {
          if (version === wallVersion) cards[i].append(document.createTextNode(error.message));
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, keys.length) }, worker));
    if (version !== wallVersion) return;
    wallLoading = false;
    $('wall-status').textContent =
      ready + ' of ' + keys.length + ' screens captured · ' + new Date().toLocaleTimeString();
    $('wall-refresh').disabled = !selectedKeys.size;
  };
  function readLocal(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  let routines = readLocal('group-routines', []);
  if (!Array.isArray(routines)) routines = [];
  routines = routines.filter(
    (r) => typeof r?.name === 'string' && Array.isArray(r.steps) && r.steps.length <= 256,
  );
  function routineControls() {
    $('routine-record').textContent = recording ? 'Finish recording' : 'Record';
    $('routine-record').disabled = playing || Boolean(state.groupMirror) || !selectedKeys.size;
    $('routine-play').disabled = recording || playing || Boolean(state.groupMirror) || !selectedKeys.size || !steps.length;
    $('routine-cancel').disabled = !playing;
    $('routine-import').disabled = recording || playing;
    $('routine-export').disabled = recording || playing || !steps.length;
    $('task-add').disabled = recording || playing || !steps.length || !selectedKeys.size;
    $('routine-save').disabled = recording || playing || !steps.length;
    $('routine-list').disabled = recording || playing;
    $('routine-delete').disabled = recording || playing || !$('routine-list').value;
  }
  function recorded(action) {
    if (!recording) return;
    const now = performance.now();
    // Gesture duration is already part of a swipe, so store only the idle interval.
    const waitMs = steps.length
      ? Math.max(0, Math.min(30000, Math.round(now - lastStep - (action.ms || 0))))
      : 0;
    steps.push({ waitMs, action });
    lastStep = now;
    if (steps.length === 256) recording = false;
    $('routine-status').textContent = steps.length + ' actions';
    routineControls();
  }
  function listRoutines(name = '') {
    $('routine-list').replaceChildren(
      new Option('Choose a saved sequence', ''),
      ...routines.map((r) => new Option(r.name, r.name)),
    );
    $('routine-list').value = name;
    routineControls();
  }
  listRoutines();
  $('routine-record').onclick = () => {
    recording = !recording;
    if (recording) {
      steps = [];
      lastStep = performance.now();
      $('routine-status').textContent = 'Recording group actions…';
    } else $('routine-status').textContent = steps.length + ' actions recorded';
    routineControls();
  };
  $('routine-save').onclick = () => {
    const name = $('routine-name').value.trim();
    if (!name || !steps.length) return showNotice('Enter a sequence name.', 'caution');
    routines = [...routines.filter((r) => r.name !== name), { name, steps: [...steps] }];
    localStorage.setItem('group-routines', JSON.stringify(routines));
    listRoutines(name);
  };
  $('routine-list').onchange = () => {
    const r = routines.find((r) => r.name === $('routine-list').value);
    steps = r ? [...r.steps] : [];
    $('routine-name').value = r?.name || '';
    $('routine-status').textContent = steps.length + ' actions';
    routineControls();
  };
  $('routine-delete').onclick = () => {
    routines = routines.filter((r) => r.name !== $('routine-list').value);
    localStorage.setItem('group-routines', JSON.stringify(routines));
    listRoutines();
  };
  $('routine-cancel').onclick = () => {
    cancelReplay = true;
  };
  $('routine-play').onclick = async () => {
    if (busy || recording || playing || !steps.length) return;
    let keys = [...selectedKeys.keys()];
    busy = playing = true;
    cancelReplay = false;
    render();
    routineControls();
    let completed = 0;
    try {
      for (const step of steps) {
        const until = performance.now() + Math.min(30000, step.waitMs);
        while (!cancelReplay && performance.now() < until)
          await new Promise((r) => setTimeout(r, Math.min(100, until - performance.now())));
        if (cancelReplay || !keys.length) break;
        const reply = await invoke(window.omni.groupAction(keys, step.action));
        if (!reply) break;
        renderResults(reply.result, 'Replay · action ' + ++completed);
        keys = reply.result.filter((row) => row.ok).map((row) => row.key);
        $('routine-status').textContent =
          completed + ' / ' + steps.length + ' actions · ' + keys.length + ' phones continuing';
      }
    } finally {
      busy = playing = false;
      render();
      routineControls();
      $('routine-status').textContent =
        (cancelReplay ? 'Stopped · ' : '') + completed + ' / ' + steps.length + ' actions';
    }
  };
  $('routine-import').onclick = async () => {
    const reply = await invoke(window.omni.sequenceFile('open'));
    if (!reply?.result) return;
    steps = reply.result.steps;
    $('routine-list').value = '';
    $('routine-name').value = reply.result.name;
    $('routine-status').textContent = steps.length + ' actions imported. Choose Replay, Save, or Queue sequence.';
    routineControls();
  };
  $('routine-export').onclick = () => invoke(window.omni.sequenceFile('save', $('routine-name').value.trim() || 'Setup sequence', steps));
  $('task-add').onclick = async () => {
    const time = $('task-time').value;
    const due = time ? new Date(time).getTime() : Date.now();
    const reply = await invoke(window.omni.taskAdd({
      name: $('routine-name').value.trim() || 'Setup sequence', steps, due, repeat: $('task-repeat').value, keys: [...selectedKeys.keys()],
    }));
    if (reply) {
      $('task-panel').open = true;
      $('task-panel').scrollIntoView({ block: 'center' });
    }
  };
  let taskStamp;
  function renderTasks() {
    const tasks = state.tasks || [];
    const stamp = JSON.stringify(tasks);
    if (stamp === taskStamp) return;
    taskStamp = stamp;
    $('task-list').innerHTML = tasks.length ? tasks.map(task => {
      const active = ['queued', 'running'].includes(task.status);
      const buttons = (active ? ['cancel'] : ['retry','remove']).map(action =>
        '<button class="link" data-task-id="' + esc(task.id) + '" data-task-action="' + action + '">' +
        ({ cancel:'Cancel', retry:'Run again', remove:'Remove' })[action] + '</button>').join('');
      const history = [...task.history].reverse().map(run => '<li>' + esc(new Date(run.finished).toLocaleString() + ' · ' + run.status) +
        '<ul>' + run.rows.map(row => '<li>' + esc(label(row.key) + ' · ' + row.completed + ' / ' + task.count + (row.error ? ' · ' + row.error : '')) + '</li>').join('') + '</ul></li>').join('');
      return '<article><strong>' + esc(task.name) + '</strong><p>' + esc(task.status + ' · ' + task.keys.length + ' phones · ' + new Date(task.due).toLocaleString() +
        (task.repeat === 'daily' ? ' · every 24 hours' : '')) + '</p><div class="action-row">' + buttons + '</div>' +
        (history ? '<details><summary>Run history</summary><ul>' + history + '</ul></details>' : '') + '</article>';
    }).join('') : '<p>No queued tasks.</p>';
  }
  $('task-list').onclick = event => {
    const button = event.target.closest('button[data-task-action]');
    if (button) void invoke(window.omni.taskChange(button.dataset.taskId, button.dataset.taskAction));
  };
  let presets = readLocal('omni-groups', []);
  if (!Array.isArray(presets)) presets = [];
  presets = presets.filter(
    (item) =>
      typeof item?.name === 'string' &&
      Array.isArray(item.devices) &&
      item.devices.every(
        (pair) => Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === 'string'),
      ),
  );
  const presetSelect = $('group-presets');
  function renderPresets(value = '') {
    presetSelect.replaceChildren(
      new Option('Choose a saved group', ''),
      ...presets.map((item) => new Option(item.name, item.name)),
    );
    presetSelect.value = value;
  }
  renderPresets();
  const keySelect = $('group-map-key');
  for (const key of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') keySelect.add(new Option(key, key));
  function mapping() {
    return readLocal('group-taps:' + leader, {});
  }
  function optionsFor(phone) {
    return ['usb', 'wifi', 'emulator']
      .map((kind) => phone?.connections.find((c) => c.kind === kind && c.state === 'device'))
      .find(Boolean);
  }
  function label(key) {
    return selectedKeys.get(key) || key;
  }
  function renderResults(results, operation) {
    const passed = results.filter((row) => row.ok).length;
    $('group-status').textContent = operation + ' · ' + passed + ' of ' + results.length + ' accepted';
    $('group-results').innerHTML = results
      .map(
        (row) =>
          '<li class="' +
          (row.ok ? '' : 'failed') +
          '">' +
          esc(label(row.key)) +
          ' · ' +
          esc(row.ok ? row.value || 'Done' : row.error) +
          '</li>',
      )
      .join('');
  }
  function discardPreview() {
    previewVersion++;
    pendingPreview = undefined;
    pointer = undefined;
    displayed = '';
    screen.hidden = true;
    markers();
    screen.removeAttribute('src');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    $('group-preview-note').hidden = false;
  }
  async function refreshPreview() {
    const key = leader;
    if (!key || pendingPreview === key || currentPage !== 'groups' || !page.querySelector('.group-console').open) return;
    discardPreview();
    pendingPreview = key;
    const version = previewVersion;
    $('group-preview-note').textContent = 'Reading screen…';
    try {
      const reply = await window.omni.groupPreview(key);
      if (version !== previewVersion) return;
      if (!reply.ok) throw new Error(reply.error);
      previewUrl = URL.createObjectURL(new Blob([reply.result], { type: 'image/jpeg' }));
      screen.src = previewUrl;
      await screen.decode();
      if (version !== previewVersion) return;
      displayed = key;
      screen.hidden = false;
      markers();
      const sample = document.createElement('canvas');
      sample.width = sample.height = 32;
      const ctx = sample.getContext('2d');
      ctx.drawImage(screen, 0, 0, 32, 32);
      const pixels = ctx.getImageData(0, 0, 32, 32).data;
      const blank = !pixels.some((value, i) => i % 4 !== 3 && value > 8);
      const note = $('group-preview-note');
      note.hidden = !blank;
      if (blank) note.textContent = 'The phone returned a black snapshot. Choose Check screen to see what Android reports.';
    } catch (error) {
      if (version === previewVersion) $('group-preview-note').textContent = error.message;
    } finally {
      if (version === previewVersion) pendingPreview = undefined;
    }
  }
  function render() {
    groupNav.hidden = currentPage !== 'groups';
    if (currentPage !== 'groups') {
      if (wasVisible) {
        clearTimeout(startTimer);
        cancelReplay = true;
        recording = false;
        wasVisible = false;
        if (live) void stopLive();
        discardPreview();
        clearWall();
        wallShape = undefined;
        lastShape = undefined;
        binding = '';
      }
      wasVisible = false;
      return;
    }
    if (!wasVisible) scheduleLive();
    wasVisible = true;
    const nextDefaults = JSON.stringify([state.settings?.wallQuality,state.settings?.wallColumns,state.settings?.wallSync]);
    if (!live && wallDefaults !== nextDefaults && state.settings) {
      $('wall-quality').value = state.settings.wallQuality;
      $('wall-columns').value = state.settings.wallColumns;
      $('wall-sync').checked = state.settings.wallSync;
      wallDefaults = nextDefaults;
    }
    renderTasks();
    routineControls();
    const phones = new Map(state.phones.map((phone) => [phone.key, phone]));
    const active = state.groupMirror;
    if (active) {
      selectedKeys = new Map(
        active.keys.map((key) => [key, phones.has(key) ? nameOf(phones.get(key)) : label(key)]),
      );
      leader = active.leader;
    }
    const nextWall = JSON.stringify([...selectedKeys.keys()]);
    if (nextWall !== wallShape) {
      clearWall();
      wallShape = nextWall;
      $('wall-recents-status').hidden = true;
      $('wall-status').textContent = selectedKeys.size
        ? 'Start the live wall to watch the selected phones.'
        : 'Select phones to compare their screens.';
    }
    setColumns();
    $('wall-refresh').disabled = Boolean(live) || wallLoading || !selectedKeys.size;
    $('wall-quality').disabled = Boolean(live);
    $('wall-live').disabled = !live && (!selectedKeys.size || Boolean(active));
    $('wall-live').textContent = live ? 'Stop live wall' : 'Start live wall';
    $('group-show-live').disabled = $('wall-live').disabled;
    $('group-show-live').textContent = live ? 'View live wall' : 'Start live video';
    const locked = busy || Boolean(active);
    const keys = [...new Set([...phones.keys(), ...selectedKeys.keys()])];
    const online = state.error ? [] : [...selectedKeys.keys()].filter((key) => optionsFor(phones.get(key)));
    if (!active && !online.includes(leader)) leader = online[0] || '';
    $('lead-screen-check').disabled = !online.includes(leader);
    $('lead-talkback').disabled = $('lead-screen-check').disabled;
    const pad = controlsFor('studio-group');
    const shape = JSON.stringify([
      pad.map(c => c.id),
      keys.map((key) => [
        key,
        phones.has(key) ? nameOf(phones.get(key)) : label(key),
        optionsFor(phones.get(key))?.kind,
        selectedKeys.has(key),
      ]),
      leader,
      locked,
      busy,
      recording,
      Boolean(live),
      active?.gestures,
      active?.leader,
      state.error,
      binding,
      mapping(),
      presetSelect.value,
    ]);
    if (shape === lastShape) return;
    const previouslyShown = $('group-leader').value;
    lastShape = shape;
    $('group-members').innerHTML = keys.length
      ? keys
          .map((key) => {
            const phone = phones.get(key);
            const route = !state.error && optionsFor(phone);
            return (
              '<label class="checkbox group-member"><input type="checkbox" value="' +
              esc(key) +
              '"' +
              (selectedKeys.has(key) ? ' checked' : '') +
              (locked || (!route && !selectedKeys.has(key)) ? ' disabled' : '') +
              '><span><strong>' +
              esc(phone ? nameOf(phone) : label(key)) +
              '</strong><small>' +
              esc((route ? routes[route.kind] : 'Offline') + ' · ' + key.replace(/^[^:]+:/, '')) +
              '</small></span></label>'
            );
          })
          .join('')
      : '<p>Connect a phone and approve Android debugging.</p>';
    $('group-leader').replaceChildren(...online.map((key) => new Option(label(key), key)));
    $('group-leader').value = leader;
    $('group-hid').disabled = !online.length;
    $('group-count').textContent = online.length + ' online / ' + selectedKeys.size + ' selected';
    for (const id of ['group-presets', 'group-name', 'group-all', 'group-leader']) $(id).disabled = locked;
    if (active) {
      $('routine-record').disabled = true;
      $('routine-play').disabled = true;
    }
    $('group-remove').disabled = locked || !presetSelect.value;
    $('group-save').querySelector('button').disabled = locked || !selectedKeys.size;
    $('group-native').textContent = active ? 'Close tiled windows' : 'Open tiled windows';
    $('group-native').disabled = busy || recording || (!active && online.length < 2);
    $('group-refresh').disabled = !leader || busy;
    $('group-full').disabled = !leader || $('wall-live').disabled;
    $('group-customize').disabled = !state.controlLibrary.length;
    $('group-controls-pad').innerHTML = pad.map(control => controlButton(control, '', true)).join('');
    for (const button of groupNav.querySelectorAll('button')) button.disabled = busy || !online.length;
    for (const control of page.querySelectorAll(
      '[data-group-key],[data-batch],#group-type input,#group-type button',
    )) {
      control.disabled = busy || !online.length;
    }
    for (const control of $('group-map').querySelectorAll('button,select'))
      control.disabled = locked || !online.length;
    $('group-mode').hidden = !active;
    if (active)
      $('group-mode').textContent = active.gestures
        ? 'Primary clicks, holds, and straight swipes in the lead window reach followers after release. Use Studio for group navigation and text.'
        : 'These windows show live video. Use the Studio panel for group input, or start the embedded live wall for continuous touch.';
    $('group-bind').textContent = binding ? 'Cancel target' : 'Set target';
    $('group-bindings').textContent = binding
      ? 'Click the target for ' + binding + '.'
      : 'Mapped keys · ' + (Object.keys(mapping()).join(', ') || 'None');
    markers();
    if (!leader) {
      discardPreview();
      $('group-preview-note').textContent = 'Select an online phone to see its screen.';
    } else if (previouslyShown !== leader || (!screen.src && !displayed)) {
      binding = '';
      void refreshPreview();
    }
  }
  function changed() {
    pointer = undefined;
    binding = '';
    if (live) void stopLive();
    render();
    scheduleLive();
  }
  document.addEventListener('omni-selection', render);
  $('group-members').onchange = (event) => {
    const key = event.target.value;
    if (event.target.checked) selectedKeys.set(key, nameOf(state.phones.find((p) => p.key === key)));
    else selectedKeys.delete(key);
    changed();
  };
  $('group-all').onclick = () => {
    if (state.error) return;
    for (const phone of state.phones) if (optionsFor(phone)) selectedKeys.set(phone.key, nameOf(phone));
    changed();
  };
  $('group-leader').onchange = (event) => {
    leader = event.target.value;
    render();
    void refreshPreview();
  };
  presetSelect.onchange = () => {
    const group = presets.find((item) => item.name === presetSelect.value);
    selectedKeys = new Map(group?.devices || []);
    leader = group?.leader || '';
    $('group-name').value = group?.name || '';
    changed();
  };
  $('group-save').onsubmit = (event) => {
    event.preventDefault();
    const name = $('group-name').value.trim();
    if (!name || !selectedKeys.size) return;
    if ([...selectedKeys.keys()].some((key) => !key.startsWith('serial:') && !key.startsWith('wireless:'))) {
      return showNotice(
        'This group contains a temporary connection. Select phones with stable device identities to save it.',
        'caution',
      );
    }
    presets = [...presets.filter((item) => item.name !== name), { name, devices: [...selectedKeys], leader }];
    localStorage.setItem('omni-groups', JSON.stringify(presets));
    renderPresets(name);
    render();
    showNotice('Saved group “' + name + '”.');
  };
  $('group-remove').onclick = () => {
    presets = presets.filter((item) => item.name !== presetSelect.value);
    localStorage.setItem('omni-groups', JSON.stringify(presets));
    renderPresets();
    $('group-name').value = '';
    render();
  };
  async function send(action, title, keys = [...selectedKeys.keys()], recordStep = true) {
    if (busy || !leader) return;
    const refocus = document.activeElement === screen;
    busy = true;
    render();
    try {
      const reply = await invoke(
        live && action.type === 'text'
          ? window.omni.wallKeyboard(live.id, keys, 'text', action.text)
          : window.omni.groupAction(keys, action),
      );
      if (reply) {
        renderResults(reply.result, title);
        const failures = reply.result.filter(row => !row.ok);
        if (live && failures.length) $('wall-status').textContent = failures.map(row => label(row.key) + ' · ' + row.error).join(' / ');
        if (action.type === 'key' && action.key === 'clearRecents') {
          const notice = $('wall-recents-status');
          const cleared = reply.result.length - failures.length;
          notice.textContent = keys.length === 1
            ? label(keys[0]) + ' · ' + (cleared ? 'Recents cleared.' : failures[0]?.error || 'Could not clear Recents.')
            : 'Cleared Recents on ' + cleared + ' of ' + keys.length + ' selected phones.';
          notice.hidden = false;
        }
        if (recordStep && reply.result.some((row) => row.ok)) recorded(action);
      }
    } finally {
      busy = false;
      render();
      if (!live) await refreshPreview();
      if (refocus && currentPage === 'groups' && document.activeElement === document.body && !screen.hidden)
        screen.focus({ preventScroll: true });
    }
  }
  $('group-hid').onclick = () => window.omniHid.open([...selectedKeys.keys()]);
  $('group-customize').onclick = () => editControls('studio-group');
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-group-key]');
    if (button && currentPage === 'groups' && !button.disabled)
      void send({ type: 'key', key: button.dataset.groupKey }, button.getAttribute('aria-label') || button.textContent);
  });
  $('group-type').onsubmit = async (event) => {
    event.preventDefault();
    await send({ type: 'text', text: $('group-text').value }, 'Send text');
  };
  for (const button of page.querySelectorAll('[data-batch]'))
    button.onclick = async () => {
      if (busy || !selectedKeys.size) return;
      busy = true;
      render();
      try {
        const reply = await invoke(
          window.omni.groupBatch(
            [...selectedKeys.keys()],
            button.dataset.batch,
            $('batch-package').value.trim(),
          ),
        );
        if (reply?.result) renderResults(reply.result, button.textContent);
      } finally {
        busy = false;
        render();
      }
    };
  $('group-refresh').onclick = refreshPreview;
  $('lead-screen-check').onclick = () => showDisplayCheck(leader);
  $('lead-talkback').onclick = () => showTalkBack(leader);
  page.querySelector('.group-console').ontoggle = () => { if (page.querySelector('.group-console').open) void refreshPreview(); };
  $('group-native').onclick = async () => {
    clearTimeout(startTimer);
    if (live) await stopLive();
    busy = true;
    render();
    try {
      const reply = await invoke(
        state.groupMirror
          ? window.omni.groupStop()
          : window.omni.groupStart([...selectedKeys.keys()], leader, Number($('wall-columns').value)),
      );
      if (reply) {
        const snapshot = await invoke(window.omni.state());
        if (snapshot) applyState(snapshot.result);
      }
    } finally {
      busy = false;
      render();
    }
  };
  window.omni.onGroupResults((results) => renderResults(results, 'Mirror followers'));
  $('group-bind').onclick = () => {
    binding = binding ? '' : keySelect.value;
    render();
  };
  $('group-unbind').onclick = () => {
    const map = mapping();
    delete map[keySelect.value];
    localStorage.setItem('group-taps:' + leader, JSON.stringify(map));
    binding = '';
    render();
  };
  function point(event) {
    const r = screen.getBoundingClientRect();
    const unit = (n) => Math.max(0, Math.min(1, n));
    return { x: unit((event.clientX - r.left) / r.width), y: unit((event.clientY - r.top) / r.height) };
  }
  screen.oncontextmenu = event => {
    event.preventDefault();
    if (!playing && !pointer && !binding && !state.groupMirror && displayed && displayed === leader)
      void send({ type: 'key', key: 'back' }, 'Back');
  };
  screen.onpointerdown = (event) => {
    if (state.platform === 'darwin' && event.ctrlKey && event.pointerType === 'mouse') return;
    if (
      busy ||
      state.groupMirror ||
      !displayed ||
      displayed !== leader ||
      !event.isPrimary ||
      event.button !== 0
    )
      return;
    screen.focus();
    screen.setPointerCapture(event.pointerId);
    pointer = { ...point(event), id: event.pointerId, time: performance.now() };
  };
  screen.onpointercancel = screen.onlostpointercapture = () => {
    pointer = undefined;
  };
  screen.onpointerup = (event) => {
    if (!pointer || pointer.id !== event.pointerId || leader !== displayed) return;
    const from = pointer;
    pointer = undefined;
    const end = point(event);
    if (binding) {
      localStorage.setItem('group-taps:' + leader, JSON.stringify({ ...mapping(), [binding]: end }));
      binding = '';
      render();
      return;
    }
    const ms = Math.min(5000, Math.round(performance.now() - from.time));
    void send({ type: 'gesture', x: from.x, y: from.y, endX: end.x, endY: end.y, ms }, 'Touch');
  };
  screen.onkeydown = (event) => {
    if (
      busy ||
      state.groupMirror ||
      !displayed ||
      displayed !== leader ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const key = event.key.toUpperCase();
    const pos = mapping()[key];
    if (!pos) return;
    event.preventDefault();
    void send({ type: 'gesture', ...pos, endX: pos.x, endY: pos.y, ms: 0 }, 'Shortcut ' + key);
  };
})();
