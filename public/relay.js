let relayQueue = Promise.resolve();
function sendRelay(command) {
  const topic = document.getElementById('topic').value.trim();
  const note = document.getElementById('relayNote');
  if (!topic) return;
  if (!/^jarvis-[A-Za-z0-9_-]{8,60}$/.test(topic)) {
    note.textContent = 'Use jarvis- followed by 8 to 60 letters, digits, hyphens or underscores.';
    return;
  }
  if (command.startsWith('say:')) {
    const ascii = command.slice(4).replace(/[^\x20-\x7E]/g, '').trim();
    command = 'say:' + (ascii || 'Response ready').slice(0, 42);
  }
  relayQueue = relayQueue.then(async () => {
    try {
      const res = await fetch('/.netlify/functions/relay', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({topic, command})
      });
      if (!res.ok) throw new Error('Relay failed');
      note.textContent = 'Sent ' + command.split(':')[0] + ' to public relay.';
    } catch {
      note.textContent = 'Relay failed. Use the deployed Netlify site and check the topic.';
    }
  });
}
