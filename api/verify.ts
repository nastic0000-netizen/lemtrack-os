// Vercel Serverless Function: POST /api/verify
// Proxies optional OpenRouter (text brief-compliance) & NVIDIA (vision OCR) calls
// so API keys are NEVER exposed to the browser bundle.

interface VerifyRequestBody {
  deliverable?: {
    id: string;
    channel: string;
    post_url: string;
    caption: string;
    transcript_or_notes: string;
    proof_image_base64?: string;
  };
  campaign?: {
    name: string;
    client: string;
    key_message: string;
    required_mentions?: string[];
    required_hashtags?: string[];
  };
}

interface AICheckItem {
  criterion: 'brief_aligned' | 'cta_present' | 'brand_safe';
  passed: boolean;
  evidence_quote: string;
}

const OPENROUTER_FREE_MODELS = [
  'meta-llama/llama-3.2-3b-instruct:free',
  'google/gemma-2-9b-it:free',
  'mistralai/mistral-7b-instruct:free',
];

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeAiPayload(parsed: Record<string, unknown>): {
  ai_checklist: AICheckItem[];
  sentiment: 'positive' | 'neutral' | 'negative';
  brand_safety_flag: boolean;
} | null {
  const rawList = Array.isArray(parsed.ai_checklist) ? parsed.ai_checklist : null;
  if (!rawList || rawList.length < 3) return null;

  const validCriteria = new Set(['brief_aligned', 'cta_present', 'brand_safe']);
  const normalized: AICheckItem[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const criterion = String(obj.criterion ?? '');
    if (!validCriteria.has(criterion)) continue;
    normalized.push({
      criterion: criterion as AICheckItem['criterion'],
      passed: Boolean(obj.passed),
      evidence_quote: String(obj.evidence_quote ?? '').slice(0, 220) || 'No quote provided.',
    });
  }

  if (normalized.length < 3) return null;

  const rawSent = String(parsed.sentiment ?? 'neutral').toLowerCase();
  const sentiment: 'positive' | 'neutral' | 'negative' =
    rawSent === 'positive' || rawSent === 'negative' ? rawSent : 'neutral';

  const brandSafetyFlag =
    Boolean(parsed.brand_safety_flag) ||
    !normalized.find((c) => c.criterion === 'brand_safe')?.passed;

  return {
    ai_checklist: normalized,
    sentiment,
    brand_safety_flag: brandSafetyFlag,
  };
}

async function runNvidiaVisionOcr(
  apiKey: string,
  base64Image: string
): Promise<string | null> {
  try {
    const resp = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'meta/llama-3.2-11b-vision-instruct',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Extract all visible text, @mentions, #hashtags, promo codes, and brand logos from this social story screenshot accurately.',
              },
              {
                type: 'image_url',
                image_url: { url: base64Image },
              },
            ],
          },
        ],
        max_tokens: 350,
        temperature: 0.1,
      }),
    });

    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  }
}

async function runOpenRouterCompliance(
  apiKey: string,
  textToAnalyze: string,
  campaignKeyMessage: string,
  campaignName: string,
  clientName: string
): Promise<{
  ai_checklist: AICheckItem[];
  sentiment: 'positive' | 'neutral' | 'negative';
  brand_safety_flag: boolean;
  model_used: string;
} | null> {
  const systemPrompt =
    'You are a strict marketing compliance verifier. Return ONLY valid JSON with no markdown. Never invent quotes; quote exact snippets from the submission text.';

  const userPrompt = `Campaign: "${campaignName}" by "${clientName}"
Key Message: "${campaignKeyMessage}"
Submission Text: """${textToAnalyze}"""

Return ONLY this JSON shape:
{
  "ai_checklist": [
    { "criterion": "brief_aligned", "passed": boolean, "evidence_quote": "exact quote or explanation" },
    { "criterion": "cta_present", "passed": boolean, "evidence_quote": "exact quote or explanation" },
    { "criterion": "brand_safe", "passed": boolean, "evidence_quote": "exact quote or explanation" }
  ],
  "sentiment": "positive" | "neutral" | "negative",
  "brand_safety_flag": boolean
}`;

  for (const model of OPENROUTER_FREE_MODELS) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://lemtrack-os.vercel.app',
          'X-Title': 'LemTrack Verification OS',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.1,
          max_tokens: 450,
        }),
      });

      if (resp.status === 429 || !resp.ok) continue;

      const data = (await resp.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) continue;

      const parsed = extractJsonObject(content);
      if (!parsed) continue;

      const normalized = normalizeAiPayload(parsed);
      if (!normalized) continue;

      return { ...normalized, model_used: model };
    } catch {
      continue;
    }
  }

  return null;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body: VerifyRequestBody = req.body ?? {};
  const deliverable = body.deliverable;
  const campaign = body.campaign;

  if (!deliverable || !campaign) {
    return res.status(400).json({ error: 'Missing deliverable or campaign payload.' });
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();

  let ocrText: string | null = null;
  let usedVision = false;

  if (nvidiaKey && deliverable.proof_image_base64) {
    ocrText = await runNvidiaVisionOcr(nvidiaKey, deliverable.proof_image_base64);
    if (ocrText) usedVision = true;
  }

  const combinedText = [
    deliverable.caption,
    deliverable.transcript_or_notes,
    ocrText ? `[OCR]: ${ocrText}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (!openRouterKey) {
    return res.status(200).json({
      fallback: true,
      reason: 'OPENROUTER_API_KEY not configured — using deterministic local engine.',
      ocr_text: ocrText,
      engine_source: usedVision ? 'nvidia_vision_hybrid' : 'deterministic_local',
    });
  }

  const aiResult = await runOpenRouterCompliance(
    openRouterKey,
    combinedText,
    campaign.key_message,
    campaign.name,
    campaign.client
  );

  if (!aiResult) {
    return res.status(200).json({
      fallback: true,
      reason: 'Upstream free LLM models unavailable or rate-limited — fell back to deterministic local engine.',
      ocr_text: ocrText,
      engine_source: 'deterministic_local',
    });
  }

  return res.status(200).json({
    fallback: false,
    ocr_text: ocrText,
    engine_source: usedVision ? 'nvidia_vision_hybrid' : 'openrouter_hybrid',
    model_used: aiResult.model_used,
    ai_checklist: aiResult.ai_checklist,
    sentiment: aiResult.sentiment,
    brand_safety_flag: aiResult.brand_safety_flag,
  });
}
