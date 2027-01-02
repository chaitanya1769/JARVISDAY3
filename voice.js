const $ = id => document.getElementById(id);
let recorder = null, stream = null, timer = null, busy = false;
let turns = [], replyLocale = 'en-US', receiptVersion = 0, queue = Promise.resolve();

function mode(name, text) {
  $('face').dataset.mode = name;
  $('status').textContent = text;
}
function controls() {
  const recording = recorder && recorder.state === 'recording';
  $('record').disabled = busy || !!recording;
  $('stop').disabled = !recording;
  $('ask').disabled = busy || !!recording;
  $('reset').disabled = busy || !!recording;
}
async function request(path, body) {
  const res = await fetch('/.netlify/functions/' + path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function topic() {
  const value = $('topic').value.trim();
  return /^jarvis-[A-Za-z0-9_-]{8,53}$/.test(value) ? value : '';
}
function send(command) {
  const channel = topic();
  if (!channel) {
    $('relayStatus').textContent = 'Enter a valid relay topic.';
    return Promise.resolve(null);
  }
  queue = queue.then(async () => {
    try {
      const result = await request('relay', {topic:channel, command});
      $('relayStatus').textContent = 'Relay published ' + command.split(':')[0] + '.';
      return {id:result.id, channel};
    } catch (error) {
      $('relayStatus').textContent = 'Relay failed: ' + error.message;
      return null;
    }
  });
  return queue;
}
async function confirmDevice(id, channel, version) {
  $('deviceStatus').textContent = 'Waiting for ESP32 confirmation…';
  for (let n=0; n<10; n++) {
    await new Promise(resolve => setTimeout(resolve, 10000));
    if (version !== receiptVersion) return;
    try {
      const res = await fetch('/.netlify/functions/receipt?topic=' +
        encodeURIComponent(channel) + '&id=' + encodeURIComponent(id), {cache:'no-store'});
      const data = await res.json();
      if (res.ok && data.received) {
        $('deviceStatus').textContent = data.dual
          ? 'ESP32 confirmed both OLEDs were updated.'
          : 'ESP32 confirmed the face OLED. Check the second OLED.';
        return;
      }
    } catch {}
  }
  if (version === receiptVersion) $('deviceStatus').textContent =
    'No ESP32 confirmation yet. Check UART0 and the matching topic.';
}
function stopTracks() {
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
}
function wavBase64(buffer) {
  const samples = buffer.getChannelData(0);
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const str = (offset, value) => {
    for (let i=0; i<value.length; i++) view.setUint8(offset+i, value.charCodeAt(i));
  };
  str(0, 'RIFF'); view.setUint32(4, 36+samples.length*2, true);
  str(8, 'WAVE'); str(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate*2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, samples.length*2, true);
  for (let i=0; i<samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44+i*2, v < 0 ? v*32768 : v*32767, true);
  }
  let binary = '';
  for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
async function transcribe(blob) {
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  return request('transcribe', {audio:wavBase64(decoded), language:$('lang').value});
}
$('record').onclick = async () => {
  if (busy || recorder) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.OfflineAudioContext) {
    mode('idle', 'Recording is unavailable. Open the HTTPS site in Chrome or Edge, or type below.');
    return;
  }
  busy = true; controls();
  try {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
    const mime = ['audio/webm;codecs=opus','audio/webm','audio/mp4']
      .find(type => MediaRecorder.isTypeSupported(type));
    const r = mime ? new MediaRecorder(stream, {mimeType:mime}) : new MediaRecorder(stream);
    recorder = r;
    const chunks = [];
    let failed = false;
    r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    r.onerror = () => { failed = true; mode('idle', 'Recording failed. Try again.'); };
    r.onstop = async () => {
      clearTimeout(timer); stopTracks(); recorder = null;
      if (failed || !chunks.length) { busy = false; controls(); return; }
      busy = true; controls(); mode('thinking', 'Transcribing audio in the cloud…');
      try {
        const result = await transcribe(new Blob(chunks, {type:r.mimeType}));
        $('question').value = result.text;
        mode('idle', 'Transcription ready');
        busy = false; controls();
        if ($('auto').checked) $('ask').click();
      } catch (error) {
        mode('idle', 'Transcription: ' + error.message);
        busy = false; controls();
      }
    };
    r.start(); busy = false; controls();
    mode('listening', 'Recording. Speak now, then click Stop and transcribe.');
    send('listen');
    timer = setTimeout(() => { if (r.state === 'recording') r.stop(); }, 12000);
  } catch (error) {
    stopTracks(); recorder = null; busy = false; controls();
    mode('idle', 'Microphone: ' + error.message);
  }
};
$('stop').onclick = () => { if (recorder?.state === 'recording') recorder.stop(); };
$('ask').onclick = async () => {
  const question = $('question').value.trim();
  if (!question || busy || recorder) return;
  busy = true; controls(); receiptVersion++;
  $('reply').value = ''; $('speak').disabled = true;
  mode('thinking', 'Asking cloud AI…');
  $('deviceStatus').textContent = 'Waiting for cloud reply.';
  send('think');
  try {
    const data = await request('ai', {question, turns});
    $('reply').value = data.reply;
    $('caption').textContent = 'OLED caption: ' + data.display;
    replyLocale = data.languageCode || 'en-US';
    turns = [...turns, {role:'user',content:question}, {role:'assistant',content:data.reply}].slice(-8);
    mode('speaking', 'Cloud reply received');
    $('speak').disabled = false;
    const version = receiptVersion;
    send('say:' + data.display).then(result => {
      if (result?.id && version === receiptVersion) confirmDevice(result.id, result.channel, version);
    });
    if ($('read').checked) $('speak').click();
  } catch (error) { mode('idle', 'Cloud: ' + error.message); }
  finally { busy = false; controls(); }
};
$('speak').onclick = () => {
  if (!('speechSynthesis' in window)) { mode('idle', 'Speech playback unavailable.'); return; }
  const speech = new SpeechSynthesisUtterance($('reply').value);
  speech.lang = replyLocale;
  speech.onstart = () => mode('speaking', 'Speaking');
  speech.onend = () => mode('idle', 'Ready');
  speech.onerror = () => mode('idle', 'Playback unavailable. Click Speak reply to retry.');
  speechSynthesis.cancel(); speechSynthesis.speak(speech);
};
$('silence').onclick = () => {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  mode('idle', 'Speech stopped');
};
$('reset').onclick = () => {
  if (busy || recorder) return;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  turns = []; receiptVersion++;
  $('question').value = ''; $('reply').value = ''; $('speak').disabled = true;
  $('caption').textContent = 'OLED caption will appear here.';
  $('deviceStatus').textContent = 'Waiting for ESP32 confirmation.';
  mode('idle', 'Ready'); send('idle');
};
controls();
