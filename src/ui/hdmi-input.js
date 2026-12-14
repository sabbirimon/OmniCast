'use strict';

(() => {
  const el = id => document.getElementById('hdmi-' + id);
  const dialog = el('dialog'), inputs = el('device'), video = el('video');
  const status = text => { el('status').textContent = text; };
  let revision = 0;
  let scan = 0;
  let opening = false;
  let stream;
  let pendingSave = false;
  let recording;
  let closing = false;

  function controls() {
    const running = Boolean(stream);
    inputs.disabled = running || opening;
    el('refresh').disabled = running || opening;
    el('preview').disabled = !inputs.value || running || opening || pendingSave || !!recording;
    el('stop').disabled = !running && !opening;
    el('record').disabled = !running || pendingSave || (recording && recording.recorder.state === 'inactive') || !window.MediaRecorder;
    el('record').textContent = recording ? 'Stop recording' : 'Record video';
  }

  async function enumerate() {
    if (!dialog.open || stream || opening) return;
    const current = ++scan;
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId);
      if (current !== scan || !dialog.open || stream || opening) return;
      el('access').hidden = devices.length > 0 || state.platform !== 'darwin';
      const selected = inputs.value;
      inputs.replaceChildren(new Option('Choose a video input', ''));
      devices.forEach((d, index) => inputs.add(new Option(d.label || 'Video input ' + (index + 1), d.deviceId)));
      inputs.value = devices.some(d => d.deviceId === selected) ? selected : '';
      if (!recording && !pendingSave) status(devices.length ? 'Choose the video input, then start preview.'
        : 'No video inputs are available. Connect a USB capture device and allow camera access for OmniCast in system settings.');
    } catch (error) {
      if (current === scan && dialog.open) status(error.message);
    }
    controls();
  }

  async function answer(promise) {
    const reply = await promise;
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
  }

  function stopPreview(message) {
    revision++;
    scan++;
    opening = false;
    if (recording && recording.recorder.state !== 'inactive') recording.recorder.stop();
    video.srcObject = null;
    video.hidden = true;
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    status(message);
    controls();
  }

  el('preview').onclick = async () => {
    if (!inputs.value || opening || stream) return;
    const current = ++revision;
    opening = true;
    scan++;
    controls();
    status('Opening the selected video input…');
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: inputs.value }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (current !== revision || !dialog.open) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      stream.getVideoTracks()[0].onended = () => {
        if (stream === acquired) stopPreview('Video input disconnected. Reconnect it, then refresh inputs.');
      };
      video.srcObject = stream;
      await video.play();
      if (current !== revision) return;
      video.hidden = false;
      opening = false;
      status('Preview active · ' + video.videoWidth + ' × ' + video.videoHeight);
      controls();
    } catch (error) {
      if (current === revision) {
        stopPreview('Could not open this input. ' + error.message);
        if (error.name === 'NotAllowedError' && state.platform === 'darwin') el('access').hidden = false;
      }
    }
  };

  el('record').onclick = async () => {
    if (recording) {
      if (recording.recorder.state !== 'inactive') recording.recorder.stop();
      controls();
      return;
    }
    if (!stream || pendingSave) return;
    const current = revision;
    let id;
    pendingSave = true;
    controls();
    try {
      const mimeType = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('WebM recording is unavailable on this computer.');
      const recorder = new MediaRecorder(stream, { mimeType });
      id = await answer(window.omni.hdmiRecordStart());
      if (!id) return;
      if (current !== revision || !dialog.open) {
        await answer(window.omni.hdmiRecordFinish(id, false));
        return;
      }
      let markFinished;
      const finished = new Promise(resolve => { markFinished = resolve; });
      const clip = { recorder, finished, writes: Promise.resolve(), backlog: 0, error: null };
      function fail(error) {
        clip.error ??= error;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || clip.error) return;
        clip.backlog += data.size;
        if (clip.backlog > 32 * 1024 * 1024) {
          fail(new Error('The recording destination could not keep up with the video.'));
          return;
        }
        clip.writes = clip.writes.then(async () => {
          for (let offset = 0; offset < data.size && !clip.error; offset += 1024 * 1024) {
            const bytes = new Uint8Array(await data.slice(offset, offset + 1024 * 1024).arrayBuffer());
            await answer(window.omni.hdmiRecordChunk(id, bytes));
          }
        }).catch(fail).finally(() => { clip.backlog -= data.size; });
      };
      recorder.onerror = event => fail(event.error || new Error('The video encoder stopped.'));
      recorder.onstop = async () => {
        try {
          await clip.writes;
          const name = await answer(window.omni.hdmiRecordFinish(id, !clip.error));
          if (clip.error) throw clip.error;
          status('Saved ' + name);
        } catch (error) { closing = false; status('Could not save video. ' + error.message); }
        finally {
          recording = undefined;
          markFinished();
          controls();
          if (closing && dialog.open) dialog.close();
        }
      };
      recorder.onstart = () => {
        status('Recording video');
        el('status').insertAdjacentHTML('beforeend', sessionClock({ recordingReady: true, recordingStartedAt: Date.now() }));
      };
      recorder.start(500);
      recording = clip;
      status('Recording video…');
    } catch (error) {
      if (id) await window.omni.hdmiRecordFinish(id, false).catch(() => {});
      status(error.message);
    } finally {
      pendingSave = false;
      controls();
    }
  };

  function closeDialog() {
    closing = true;
    stopPreview(recording ? 'Saving recording…' : '');
    if (!recording) dialog.close();
  }
  el('open').onclick = () => {
    closing = false;
    dialog.showModal();
    void enumerate();
  };
  el('close').onclick = closeDialog;
  dialog.oncancel = event => { event.preventDefault(); closeDialog(); };
  el('stop').onclick = () => stopPreview(recording ? 'Saving recording…' : 'Preview stopped.');
  el('access').onclick = async () => {
    try {
      if (await answer(window.omni.hdmiVideoAccess())) await enumerate();
      else status('Allow camera access for OmniCast in System Settings → Privacy & Security → Camera, then refresh inputs.');
    } catch (error) { status(error.message); }
  };
  el('refresh').onclick = enumerate;
  inputs.onchange = controls;
  navigator.mediaDevices?.addEventListener('devicechange', enumerate);
  // Main requests a flush before closing the window or quitting Studio.
  window.finishHdmiRecording = async () => {
    const clip = recording;
    stopPreview('Saving recording…');
    if (clip) await clip.finished;
  };
  window.addEventListener('pagehide', () => stopPreview(''));
})();
