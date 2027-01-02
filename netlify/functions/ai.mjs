const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers:{'Content-Type':'application/json'}
});

export default async function handler(req) {
  if (req.method !== 'POST') return json({error:'Use POST.'}, 405);
  if (!process.env.GEMINI_API_KEY) {
    return json({error:'Cloud AI is not configured. Add GEMINI_API_KEY in Netlify.'}, 503);
  }
  let data;
  try { data = await req.json(); } catch { return json({error:'Invalid request.'}, 400); }
  if (typeof data?.question !== 'string' || !data.question.trim() || data.question.length > 1000) {
    return json({error:'Enter a question of up to 1000 characters.'}, 400);
  }
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(model)) return json({error:'Invalid model name.'}, 503);
  const history = Array.isArray(data.turns) ? data.turns.slice(-8)
    .filter(t => t && ['user','assistant'].includes(t.role) && typeof t.content === 'string')
    .map(t => ({role:t.role === 'assistant' ? 'model' : 'user',
      parts:[{text:t.content.slice(0, 2000)}]})) : [];
  const instruction = 'You are Mini JARVIS, a helpful conversational assistant. ' +
    'Answer the user in the language of their latest message unless they request another. ' +
    'Give a useful, concise answer. If uncertain, say so. Return JSON with reply, ' +
    'display and languageCode. reply is the full answer. display is a short English ' +
    'summary of at most 42 printable ASCII characters for a small OLED. ' +
    'languageCode is a BCP 47 language tag for speaking the reply. ' +
    'Use plain text in reply. Do not invent local campus information. ' +
    'If campus information is needed and is not supplied, say it is unavailable. ' +
    'Optional campus information: ' + (process.env.JARVIS_CONTEXT || 'None supplied.').slice(0, 4000);
  try {
    // Netlify AI Gateway sets GOOGLE_GEMINI_BASE_URL alongside its own key. With your own
    // GEMINI_API_KEY the gateway leaves both alone, so requests go straight to Google.
    const baseUrl = (process.env.GOOGLE_GEMINI_BASE_URL ||
      'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    const res = await fetch(baseUrl + '/v1beta/models/' +
      model + ':generateContent', {
      method:'POST',
      headers:{'Content-Type':'application/json', 'x-goog-api-key':process.env.GEMINI_API_KEY},
      body:JSON.stringify({
        systemInstruction:{parts:[{text:instruction}]},
        contents:[...history, {role:'user', parts:[{text:data.question.trim()}]}],
        generationConfig:{maxOutputTokens:1600, responseMimeType:'application/json',
          responseSchema:{type:'OBJECT', properties:{
            reply:{type:'STRING'}, display:{type:'STRING'}, languageCode:{type:'STRING'}
          }, required:['reply','display','languageCode']}}
      })
    });
    if (!res.ok) {
      const errors = {
        401:'Check the Gemini API key in Netlify.',
        403:process.env.GOOGLE_GEMINI_BASE_URL
          ? 'AI answers are not set up yet. Add your own GEMINI_API_KEY in Netlify.'
          : 'Check Gemini model access and your API account.',
        404:'The selected Gemini model is unavailable. Check GEMINI_MODEL.',
        429:'Gemini quota reached. Wait or check your API quota.'
      };
      return json({error:errors[res.status] || 'Gemini request failed (HTTP ' + res.status + ').'}, 502);
    }
    const result = await res.json();
    const parts = result.candidates?.[0]?.content?.parts || [];
    const raw = parts.filter(p => !p.thought).map(p => p.text || '').join('');
    let answer;
    try { answer = JSON.parse(raw); } catch {
      return json({error:'The model returned an incomplete answer. Try again.'}, 502);
    }
    if (typeof answer.reply !== 'string' || !answer.reply.trim()) {
      return json({error:'The model returned no answer.'}, 502);
    }
    const display = String(answer.display || '').replace(/[^\x20-\x7E]/g, ' ').trim().slice(0, 42) || 'Response ready';
    const languageCode = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(answer.languageCode || '')
      ? answer.languageCode : 'en-US';
    return json({reply:answer.reply.trim(), display, languageCode});
  } catch {
    return json({error:'Could not reach Gemini. Try again later.'}, 502);
  }
}
