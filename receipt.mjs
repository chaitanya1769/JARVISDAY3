const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}
});
export default async function handler(req) {
  if (req.method !== 'GET') return json({error:'Use GET.'}, 405);
  const url = new URL(req.url);
  const topic = url.searchParams.get('topic') || '';
  const id = url.searchParams.get('id') || '';
  if (!/^jarvis-[A-Za-z0-9_-]{8,53}$/.test(topic) || !/^[a-f0-9]{8}$/.test(id)) {
    return json({error:'Invalid topic or message ID.'}, 400);
  }
  try {
    const res = await fetch('https://ntfy.sh/' + topic + '-ack/raw?poll=1&since=latest',
      {cache:'no-store'});
    if (!res.ok) return json({error:'Receipt service unavailable.'}, 502);
    const message = (await res.text()).trim();
    return json({received:message === 'ack:' + id + ':dual' || message === 'ack:' + id + ':face',
      dual:message === 'ack:' + id + ':dual'});
  } catch { return json({error:'Receipt service unavailable.'}, 502); }
}
