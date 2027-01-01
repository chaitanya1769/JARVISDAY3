const $ = id => document.getElementById(id);
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null, busy = false, turns = [], replyLocale = '';

function status(mode, text) {
  $('face').dataset.mode = mode;
  $('status').textContent = text;
}
function locale() { return $('lang').value || navigator.language || 'en-US'; }

$('listen').disabled = !Recognition;
if (!Recognition) status('idle', 'Microphone recognition unavailable. Type a question.');

$('listen').onclick = () => {
  if (!Recognition || recognition || busy) return;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  const r = new Recognition();
  recognition = r;
  let heard = false;
  r.lang = locale();
  r.continuous = false;
  r.onstart = () => {
    status('listening', 'Listening…');
    $('stop').disabled = false;
    sendRelay('listen');
  };
  r.onresult = event => {
    $('question').value = Array.from(event.results).map(x => x[0].transcript).join(' ');
    heard = true;
  };
  r.onerror = event => status('idle', 'Microphone: ' + event.error);
  r.onend = () => {
    recognition = null;
    $('stop').disabled = true;
    if (heard && $('auto').checked) $('generate').click();
    else if (heard) status('idle', 'Question ready');
  };
  try { r.start(); } catch {
    recognition = null;
    status('idle', 'Could not start the microphone.');
  }
};
$('stop').onclick = () => { if (recognition) recognition.stop(); };

$('generate').onclick = async () => {
  const question = $('question').value.trim();
  if (!question || busy || recognition) return;
  busy = true;
  $('generate').disabled = true;
  $('listen').disabled = true;
  $('reply').value = '';
  $('speak').disabled = true;
  status('thinking', 'Asking cloud AI…');
  sendRelay('think');
  try {
    const res = await fetch('/.netlify/functions/ai', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({question, turns, locale:locale()})
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Cloud request failed.');
    if (!data.reply) throw new Error('The model returned no answer.');
    $('reply').value = data.reply;
    $('displayNote').textContent = 'OLED caption: ' + data.display;
    replyLocale = data.languageCode || locale();
    turns = [...turns, {role:'user', content:question},
      {role:'assistant', content:data.reply}].slice(-8);
    sendRelay('say:' + data.display);
    status('speaking', 'Cloud reply ready');
    $('speak').disabled = false;
    if ($('readAloud').checked) $('speak').click();
  } catch (error) {
    status('idle', error.message || 'Cloud request failed.');
  } finally {
    busy = false;
    $('generate').disabled = false;
    $('listen').disabled = !Recognition;
  }
};
$('speak').onclick = () => {
  if (!('speechSynthesis' in window)) {
    status('idle', 'Speech output unavailable in this browser.');
    return;
  }
  const utterance = new SpeechSynthesisUtterance($('reply').value);
  utterance.lang = replyLocale || locale();
  utterance.onstart = () => status('speaking', 'Speaking');
  utterance.onend = () => status('idle', 'Ready');
  utterance.onerror = () => status('idle', 'Speech output unavailable.');
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
};
$('silence').onclick = () => {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  status('idle', 'Speech stopped');
};
$('reset').onclick = () => {
  if (busy) return;
  if (recognition) recognition.abort();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  turns = [];
  $('question').value = '';
  $('reply').value = '';
  $('speak').disabled = true;
  $('displayNote').textContent = 'The model also creates a short English OLED caption.';
  sendRelay('idle');
  status('idle', 'New conversation');
};
