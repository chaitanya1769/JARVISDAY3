export default async function handler(req) {
  const result = (text, status) => new Response(text, {status});
  if (req.method !== 'POST') return result('POST required', 405);
  let data;
  try { data = await req.json(); } catch { return result('Invalid input', 400); }
  if (!/^jarvis-[A-Za-z0-9_-]{8,60}$/.test(data?.topic || '') ||
      typeof data.command !== 'string' ||
      !/^(listen|think|idle|say:[\x20-\x7E]{1,42})$/.test(data.command))
    return result('Invalid topic or command', 400);
  try {
    const res = await fetch('https://ntfy.sh/' + data.topic, {
      method:'POST', body:data.command
    });
    return result(res.ok ? 'Sent' : 'Relay unavailable', res.ok ? 200 : 502);
  } catch { return result('Relay unavailable', 502); }
}
