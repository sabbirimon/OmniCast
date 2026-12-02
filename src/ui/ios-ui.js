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
    title.textContent = 'iPhone / iPad ' + ++count;
    const img = document.createElement('img'),
      qr = document.createElement('div'),
      status = document.createElement('p');
    img.hidden = true;
    img.alt = 'Apple device screen';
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
    const target = { card, qr, img, status, stop };
    targets.set(id, target);
    stop.onclick = async () => {
      await invoke(window.omni.iosStop(id));
      if (target.url) URL.revokeObjectURL(target.url);
      targets.delete(id);
      card.remove();
    };
    card.append(title, status, qr, img, stop);
    $('apple-grid').append(card);
  };
  window.omni.onIosEvent(async (event) => {
    const t = targets.get(event.id);
    if (!t) return;
    if (event.type === 'status') {
      t.status.textContent = event.message;
      t.qr.replaceChildren();
      if (event.ended) {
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
      if (t.url === url) t.img.hidden = false;
    } catch {
      /* A broadcast can end during decode. */
    } finally {
      if (old) URL.revokeObjectURL(old);
      await window.omni.iosAck(event.id);
    }
  });
})();
