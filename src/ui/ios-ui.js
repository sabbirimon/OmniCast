'use strict';
(() => {
  const targets = new Map();
  let count = 0;
  $('apple-pair').ontoggle = async () => {
    if (!$('apple-pair').open) return;
    const reply = await invoke(window.omni.iosInterfaces());
    const items = reply?.result || [];
    $('apple-interface').replaceChildren(
      ...items.map((i) => new Option(i.name + ' · ' + i.address, i.address)),
    );
    $('apple-add').disabled = !items.length;
  };
  $('apple-add').onclick = async () => {
    const reply = await invoke(window.omni.iosPair($('apple-interface').value));
    if (!reply) return;
    const { id, url } = reply.result;
    const card = document.createElement('article'),
      title = document.createElement('h3');
    title.textContent = 'Phone screen ' + ++count;
    const img = document.createElement('img'),
      qr = document.createElement('div'),
      status = document.createElement('p');
    img.hidden = true;
    img.alt = 'Shared phone screen';
    img.draggable = false;
    status.textContent = 'Scan with Camera or paste this link in OmniCast Mobile within three minutes.';
    const code = qrcode(0, 'M');
    code.addData(url);
    code.make();
    const canvas = document.createElement('canvas'),
      mod = 3,
      margin = 4;
    canvas.width = canvas.height = (code.getModuleCount() + margin * 2) * mod;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (let row = 0; row < code.getModuleCount(); row++)
      for (let col = 0; col < code.getModuleCount(); col++)
        if (code.isDark(row, col)) ctx.fillRect((col + margin) * mod, (row + margin) * mod, mod, mod);
    const field = document.createElement('input');
    field.readOnly = true;
    field.value = url;
    field.setAttribute('aria-label', 'Studio pairing link');
    field.onclick = () => field.select();
    qr.append(canvas, field);
    const stop = document.createElement('button');
    stop.className = 'link';
    stop.textContent = 'Stop receiver';
    const nav = document.createElement('div');
    nav.className = 'action-row';
    nav.hidden = true;
    const target = { card, qr, img, status, stop, nav, epoch: 0, control: false, gesture: null };
    function input(command) {
      if (target.control && !img.hidden) void invoke(window.omni.mobileShareInput(id, target.epoch, command));
    }
    for (const action of ['back', 'home', 'recents']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button secondary';
      button.textContent = action[0].toUpperCase() + action.slice(1);
      button.onclick = () => input({ action });
      nav.append(button);
    }
    function point(event) {
      const box = img.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
      return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
    }
    img.onpointerdown = event => {
      const start = point(event);
      if (!target.control || !start || !event.isPrimary || event.button !== 0 || !target.frameWidth) return;
      event.preventDefault();
      img.setPointerCapture(event.pointerId);
      target.gesture = { start, id: event.pointerId, time: performance.now(), width: target.frameWidth, height: target.frameHeight };
    };
    img.onpointerup = event => {
      const gesture = target.gesture;
      if (!gesture || gesture.id !== event.pointerId) return;
      target.gesture = null;
      const end = point(event);
      if (!end || !target.control || target.frameWidth !== gesture.width || target.frameHeight !== gesture.height) return;
      const { start, width, height } = gesture;
      const distance = Math.hypot((end.x - start.x) * img.clientWidth, (end.y - start.y) * img.clientHeight);
      const durationMs = Math.min(2000, Math.max(50, Math.round(performance.now() - gesture.time)));
      const action = distance > 8 ? 'swipe' : durationMs >= 500 ? 'longPress' : 'tap';
      input({ action, ...start, width, height, endX: end.x, endY: end.y, durationMs });
    };
    img.onlostpointercapture = img.onpointercancel = () => { target.gesture = null; };
    targets.set(id, target);
    stop.onclick = async () => {
      await invoke(window.omni.iosStop(id));
      if (target.url) URL.revokeObjectURL(target.url);
      targets.delete(id);
      card.remove();
    };
    card.append(title, status, qr, img, nav, stop);
    $('apple-grid').append(card);
  };
  window.omni.onIosEvent(async (event) => {
    const t = targets.get(event.id);
    if (!t) return;
    if (event.type === 'input') {
      t.control = event.granted === true;
      t.epoch = event.epoch;
      t.gesture = null;
      t.nav.hidden = !t.control || t.img.hidden;
      t.img.classList.toggle('mobile-input', t.control);
      t.status.textContent = t.control ? 'Android granted control. Tap, hold, or drag on the shared screen.' : 'Android screen · view only';
      return;
    }
    if (event.type === 'status') {
      t.status.textContent = event.message;
      t.qr.replaceChildren();
      if (event.ended) {
        t.control = false;
        t.epoch = 0;
        t.gesture = null;
        t.nav.hidden = true;
        t.ended = true;
        t.img.hidden = true;
        t.img.removeAttribute('src');
        if (t.url) URL.revokeObjectURL(t.url);
        t.stop.textContent = 'Remove';
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([event.bytes], { type: 'image/jpeg' }));
    const old = t.url;
    t.url = url;
    t.img.src = url;
    try {
      await t.img.decode();
      if (!t.ended && t.url === url) {
        t.frameWidth = t.img.naturalWidth;
        t.frameHeight = t.img.naturalHeight;
        t.img.hidden = false;
        t.nav.hidden = !t.control;
      }
    } catch {
      /* A broadcast can end during decode. */
    } finally {
      if (old) URL.revokeObjectURL(old);
      await window.omni.iosAck(event.id);
    }
  });
})();
