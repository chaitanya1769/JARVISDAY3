const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers:{'Content-Type':'application/json'}
});

export default async function handler(req) {
  if (req.method !== 'POST') return json({error:'Use POST.'}, 405);
  if (!process.env.GEMINI_API_KEY) return json({error:'Cloud AI is not configured.'}, 503);
  let data;
  try { data = await req.json(); } catch { return json({error:'Invalid audio request.'}, 400); }
  if (typeof data?.audio !== 'string' || data.audio.length > 700000) {
    return json({error:'Recording is too large or missing.'}, 400);
  }
  const wav = Buffer.from(data.audio, 'base64');
  if (wav.length < 100 || wav.toString('ascii', 0, 4) !== 'RIFF' ||
      wav.toString('ascii', 8, 12) !== 'WAVE') {
    return json({error:'A WAV recording is required.'}, 400);
  }
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(model)) return json({error:'Invalid model name.'}, 503);
  const hint = typeof data.language === 'string' && /^[A-Za-z -]{0,40}$/.test(data.language)
    ? data.language : '';
  const prompt = 'Transcribe the speech verbatim in its original language and script. ' +
    'Do not translate or answer it. Return only the transcription. ' +
    'If there is no intelligible speech, return NO_SPEECH. ' +
    (hint ? 'The speaker selected ' + hint + '.' : '');
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' +
      model + ':generateContent', {
      method:'POST',
      headers:{'Content-Type':'application/json', 'x-goog-api-key':process.env.GEMINI_API_KEY},
      body:JSON.stringify({contents:[{role:'user', parts:[
        {text:prompt}, {inlineData:{mimeType:'audio/wav', data:data.audio}}
      ]}], generationConfig:{maxOutputTokens:700}})
    });
    if (!res.ok) return json({error:'Audio transcription failed (HTTP ' + res.status + ').'}, 502);
    const result = await res.json();
    const text = (result.candidates?.[0]?.content?.parts || [])
      .filter(p => !p.thought).map(p => p.text || '').join('').trim();
    if (!text || text === 'NO_SPEECH') return json({error:'No speech detected. Record again.'}, 422);
    return json({text:text.slice(0, 1000)});
  } catch { return json({error:'Could not reach cloud transcription.'}, 502); }
}
