export default async function handler(req, res) {
  // 1. إعدادات CORS للسماح بالطلبات من المتصفح
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { prompt, type, sector } = req.body;
  const apiKey = process.env.OPENROUTER_API_KEY;
  const tavilyKey = process.env.TAVILY_API_KEY;

  // التحقق من وجود مفتاح OpenRouter
  if (!apiKey) {
    return res.status(500).json({ error: 'OPENROUTER_API_KEY is missing in Vercel environment variables.' });
  }

  let finalPrompt = prompt;
  let searchContext = '';

  try {
    // 2. البحث عن المنافسين عبر Tavily (إذا كان الطلب من نوع competitors)
    if (type === 'competitors') {
      if (!tavilyKey) {
        return res.status(500).json({ error: 'TAVILY_API_KEY is missing in Vercel environment variables.' });
      }
      
      const searchQuery = `Top competitors in ${sector} in Algeria, including their pricing, features, and employee count.`;
      
      const tavilyResponse = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json', 
          'Authorization': `Bearer ${tavilyKey}` 
        },
        body: JSON.stringify({ 
          query: searchQuery, 
          search_depth: "advanced", 
          include_raw_content: true, 
          max_results: 5 
        })
      });

      if (!tavilyResponse.ok) {
        const tavilyError = await tavilyResponse.text();
        throw new Error(`Tavily search failed: ${tavilyError}`);
      }
      
      const tavilyData = await tavilyResponse.json();
      searchContext = tavilyData.results 
        ? tavilyData.results.map(r => `[المصدر]: ${r.title} (${r.url})\n${r.content}`).join('\n\n') 
        : "لا توجد نتائج بحث.";
      
      finalPrompt = `أنت محلل استخبارات تنافسية. بناءً على نتائج البحث الحقيقية عن قطاع "${sector}" في الجزائر:\n${searchContext}\n\nالمطلوب: استخرج بيانات أفضل منافسين وترتيبها في مصفوفة JSON نقية فقط (بدون أي نصوص إضافية أو \`\`\`json). كل كائن يحتوي على: name, employees, funding, pricing, features, strengths, weaknesses, source_url. اكتب النتائج بنفس لغة القطاع المدخل. إذا لم تجد رقماً، اكتب "غير متوفر".`;
    } else {
      // تعليمات صارمة للغة
      finalPrompt = `أنت مستشار مالي خبير. أجب دائماً بنفس اللغة التي كُتب بها النص التالي:\n\n${prompt}`;
    }

    // 3. استدعاء OpenRouter
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://finstart-ai.vercel.app',
        'X-Title': 'FinStart DZ'
      },
      body: JSON.stringify({ 
        // تم استخدام موديل محدد وقوي لضمان الدقة وتجنب التوجيه العشوائي
        // يمكنك تغييره إلى 'deepseek/deepseek-chat' إذا كنت تريد سرعة أكبر وقيوداً أقل (يتطلب رصيداً بسيطاً)
        model: 'deepseek/deepseek-r1:free', 
        messages: [{ role: 'user', content: finalPrompt }],
        temperature: 0.7, // درجة الإبداع (أقل = دقة أعلى)
        max_tokens: 4000
      })
    });

    const data = await response.json();
    
    // 4. معالجة الأخطاء بوضوح
    if (!response.ok) {
      console.error('OpenRouter Error Details:', data); // ستظهر في Vercel Logs
      return res.status(response.status).json({ 
        error: data.error?.message || 'Error from OpenRouter',
        code: response.status
      });
    }

    // التحقق من وجود الرد
    if (!data.choices || data.choices.length === 0) {
      return res.status(500).json({ error: 'No response from AI model' });
    }

    return res.status(200).json({ result: data.choices[0].message.content });

  } catch (error) {
    console.error('Server Error:', error);
    return res.status(500).json({ error: error.message });
  }
}
