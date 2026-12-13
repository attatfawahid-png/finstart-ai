// FinStart DZ — خادم الذكاء الاصطناعي (Vercel Function)
// يحتاج متغير بيئة اسمه GEMINI_API_KEY (من https://aistudio.google.com/apikey)
// النموذج الخفيف أولاً لأنه الأسرع، ثم الأقوى احتياطاً
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest'].filter(Boolean);
export const config = { maxDuration: 60 };
const BUDGET = 50000;   // نرد قبل أن يقطع Vercel الطلب
const PER_TRY = 25000;  // أقصى انتظار لكل نموذج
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

async function askGemini(key, p) {
  const start = Date.now();
  let status = 502, error = 'تعذر الاتصال بخدمة الذكاء الاصطناعي';
  for (const model of MODELS) {
    const left = BUDGET - (Date.now() - start);
    if (left < 3000) break;
    const generationConfig = {};
    if (p.json || /JSON/.test(p.text)) generationConfig.responseMimeType = 'application/json';
    if (model === 'gemini-3.8-flash') generationConfig.thinkingConfig = { thinkingLevel: 'low' };
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: p.text }] }], generationConfig }),
        signal: AbortSignal.timeout(Math.min(PER_TRY, left))
      });
      const data = await r.json();
      if (r.ok) {
        const text = (data.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join('');
        if (text) return { text, model };
        error = 'رد فارغ من النموذج';
        continue;
      }
      status = r.status;
      error = data.error?.message || `خطأ ${r.status}`;
      // مفتاح خاطئ أو ممنوع: لا فائدة من تجربة نموذج آخر
      if (r.status === 401 || r.status === 403 || /API key/i.test(error)) break;
    } catch (e) {
      const slow = e.name === 'TimeoutError' || e.name === 'AbortError';
      status = slow ? 504 : 502;
      error = slow ? 'النموذج تأخر في الرد، أعيدي المحاولة' : e.message;
    }
  }
  return { status, error };
}

export default async function handler(req, res) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  // فتح /api/ai في المتصفح يبين إن كان الخادم والمفتاح جاهزين
  if (req.method === 'GET') {
    // /api/ai?test=1 يرسل سؤالاً قصيراً ويبين النموذج والمدة
    if (!key || !/[?&]test=1/.test(req.url || '')) return res.status(200).json({ ok: true, version: 2, hasKey: !!key, model: MODELS[0] });
    const t0 = Date.now(), out = await askGemini(key, { json: false, text: 'أجب بكلمة واحدة: مرحبا' });
    return res.status(200).json({ ok: !!out.text, version: 2, model: out.model, seconds: (Date.now() - t0) / 1000, error: out.error });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!key) return res.status(500).json({ error: 'المفتاح GEMINI_API_KEY غير موجود في إعدادات Vercel' });

  const { prompt = '', type = 'general', sector = '', lang = 'ar' } = req.body || {};
  if (!prompt && !sector) return res.status(400).json({ error: 'الطلب فارغ' });
  if (String(prompt).length > 20000) return res.status(413).json({ error: 'الطلب طويل جداً' });

  const p = buildPrompt(type, String(prompt), String(sector).slice(0, 200), lang);
  const out = await askGemini(key, p);
  if (out.text) return res.status(200).json({ result: out.text });
  return res.status(out.status).json({ error: out.error });
}
