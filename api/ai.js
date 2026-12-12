export default async function handler(req, res) {
  // إعدادات CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { prompt, type, sector } = req.body;
  const apiKey = process.env.OPENROUTER_API_KEY;
  const tavilyKey = process.env.TAVILY_API_KEY;

  // التحقق من وجود المفاتيح
  if (!apiKey) return res.status(500).json({ error: 'OpenRouter API Key is missing' });

  let finalPrompt = prompt;
  let searchContext = '';

  try {
    // 1. البحث عن المنافسين (إذا كان الطلب من نوع competitors)
    if (type === 'competitors') {
      if (!tavilyKey) throw new Error('Tavily API Key is missing');
      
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

      if (!tavilyResponse.ok) throw new Error('Tavily search failed');
      
      const tavilyData = await tavilyResponse.json();
      searchContext = tavilyData.results 
        ? tavilyData.results.map(r => `[المصدر]: ${r.title} (${r.url})\n${r.content}`).join('\n\n') 
        : "لا توجد نتائج بحث.";
      
      finalPrompt = `أنت محلل استخبارات تنافسية. بناءً على نتائج البحث الحقيقية عن قطاع "${sector}" في الجزائر:\n${searchContext}\n\nالمطلوب: استخرج بيانات أفضل منافسين وترتيبها في مصفوفة JSON نقية فقط (بدون أي نصوص إضافية أو \`\`\`json). كل كائن يحتوي على: name, employees, funding, pricing, features, strengths, weaknesses, source_url. اكتب النتائج بنفس لغة القطاع المدخل. إذا لم تجد رقماً، اكتب "غير متوفر".`;
    } else {
      // تعليمات صارمة للغة
      finalPrompt = `أنت مستشار مالي خبير. أجب دائماً بنفس اللغة التي كُتب بها النص التالي:\n\n${prompt}`;
    }

    // 2. استدعاء OpenRouter (تم تغيير الموديل هنا)
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://finstart-ai.vercel.app',
        'X-Title': 'FinStart DZ'
      },
      body: JSON.stringify({ 
        // تم استخدام موديل محدد بدلاً من openrouter/free العشوائي
        // يمكنك استبداله بـ "meta-llama/llama-3.3-70b-instruct:free" أو "deepseek/deepseek-r1:free"
        model: 'deepseek/deepseek-r1:free', 
        messages: [{ role: 'user', content: finalPrompt }],
        temperature: 0.7, // درجة الإبداع (أقل = دقة أعلى)
        max_tokens: 4000
      })
    });

    const data = await response.json();
    
    if (!response.ok) {
      // إرجاع تفاصيل الخطأ من OpenRouter
      return res.status(response.status).json({ 
        error: data.error?.message || 'Error from OpenRouter',
        details: data 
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
