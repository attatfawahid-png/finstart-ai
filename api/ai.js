// FinStart DZ — خادم الذكاء الاصطناعي (Vercel Function)
// يحتاج متغير بيئة اسمه GEMINI_API_KEY (من https://aistudio.google.com/apikey)
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-flash-latest'].filter(Boolean);
const LANGS = { ar: 'العربية', fr: 'français', en: 'English' };

function buildPrompt(type, prompt, sector, lang) {
  const l = LANGS[lang] || LANGS.ar;
  if (type === 'swot') return { json: true, text:
    `حلل هذه الفكرة في السوق الجزائري. أجب بـ JSON فقط بالمفاتيح: {"strengths":[],"weaknesses":[],"opportunities":[],"threats":[],"recommendation":""}. اللغة: ${l}. الفكرة: ${prompt}` };
  if (type === 'bmc') return { json: true, text:
    `أعد نموذج العمل BMC لهذه الفكرة. أجب بـ JSON فقط، كل قيمة نص قصير، بالمفاتيح: {"partners":"","activities":"","value":"","segments":"","channels":"","relations":"","resources":"","revenues":"","costs":""}. اللغة: ${l}. الفكرة: ${prompt}` };
  if (type === 'competitors') return { json: true, text:
    `اذكر المنافسين المحتملين في قطاع "${sector}" في الجزائر. أجب بمصفوفة JSON فقط: [{"name":"","employees":"","funding":"","pricing":"","features":"","source_url":""}]. لا تختلق أرقاماً ولا روابط: اكتب "غير معروف" للمعلومة غير المؤكدة و "#" بدل الرابط. اللغة: ${l}.` };
  return { json: false, text: prompt };
}

export default async function handler(req, res) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  // فتح /api/ai في المتصفح يبين إن كان الخادم والمفتاح جاهزين
  if (req.method === 'GET') return res.status(200).json({ ok: true, hasKey: !!key, model: MODELS[0] });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!key) return res.status(500).json({ error: 'المفتاح GEMINI_API_KEY غير موجود في إعدادات Vercel' });

  const { prompt = '', type = 'general', sector = '', lang = 'ar' } = req.body || {};
  if (!prompt && !sector) return res.status(400).json({ error: 'الطلب فارغ' });
  if (String(prompt).length > 20000) return res.status(413).json({ error: 'الطلب طويل جداً' });

  const p = buildPrompt(type, String(prompt), String(sector).slice(0, 200), lang);
  let status = 502, message = 'تعذر الاتصال بخدمة الذكاء الاصطناعي';
  for (const model of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: p.text }] }],
          generationConfig: p.json || /JSON/.test(p.text) ? { responseMimeType: 'application/json' } : {}
        })
      });
      const data = await r.json();
      if (r.ok) {
        const text = (data.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join('');
        if (text) return res.status(200).json({ result: text });
        message = 'رد فارغ من النموذج';
        continue;
      }
      status = r.status;
      message = data.error?.message || `خطأ ${r.status}`;
      // نموذج غير متوفر أو مزدحم: نجرب التالي. غير ذلك (مفتاح خاطئ...) نتوقف
      if (![404, 429, 500, 503].includes(r.status)) break;
    } catch (e) {
      message = e.message;
    }
  }
  return res.status(status).json({ error: message });
}
