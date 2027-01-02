import {randomBytes} from 'node:crypto';
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}
});
export default async function handler(req) {
  if (req.method !== 'POST') return json({error:'Use POST.'}, 405);
  let data;
  try { data = await req.json(); } catch { return json({error:'Invalid request.'}, 400); }
  if (!/^jarvis-[A-Za-z0-9_-]{8,53}$/.test(data?.topic || '') ||
      typeof data.command !== 'string' ||
      !/^(listen|think|idle|say:[\x20-\x7E]{1,100})$/.test(data.command)) {
    return json({error:'Invalid topic or command.'}, 400);
  }
  const id = data.command.startsWith('say:') ? randomBytes(4).toString('hex') : '';
  const message = id ? 'id:' + id + '|' + data.command : data.command;
  try {
    const res = await fetch('https://ntfy.sh/' + data.topic, {method:'POST', body:message});
    if (!res.ok) return json({error:'Relay rejected the message.'}, 502);
    return json({id});
  } catch { return json({error:'Relay unavailable.'}, 502); }
}
