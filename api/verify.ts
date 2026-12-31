// Vercel Serverless Function: POST /api/verify
// Server-side 2-tier AI router (FreeModel OpenAI-compatible gateway + optional
// NVIDIA vision OCR + OpenRouter secondary fallback).
// API keys are NEVER exposed to the frontend bundle.

interface VerifyRequestBody {
  mode?: 'fast' | 'deep';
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

interface NormalizedAiResult {
  ai_checklist: AICheckItem[];
  sentiment: 'positive' | 'neutral' | 'negative';
  brand_safety_flag: boolean;
  modelUsed: string;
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

function buildCompliancePrompts(
  textToAnalyze: string,
  campaignKeyMessage: string,
  campaignName: string,
  clientName: string
) {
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

  return { systemPrompt, userPrompt };
}

function buildFreeModelChain(mode: 'fast' | 'deep'): string[] {
  const fastModel = process.env.FREEMODEL_MODEL_FAST?.trim() || 'gpt-6-luna';
  const deepModel = process.env.FREEMODEL_MODEL_DEEP?.trim() || 'gpt-6.2-astra';
  const fallback1 = process.env.FREEMODEL_MODEL_FALLBACK_1?.trim() || 'claude-haiku-5.5';
  const fallback2 = process.env.FREEMODEL_MODEL_FALLBACK_2?.trim() || 'glm-5.3';

  const primary = mode === 'deep' ? deepModel : fastModel;
  return Array.from(new Set([primary, fallback1, fallback2].filter(Boolean)));
}

async function runFreeModelRouter(
  baseUrl: string,
  apiKey: string,
  models: string[],
  textToAnalyze: string,
  campaignKeyMessage: string,
  campaignName: string,
  clientName: string,
  proofImageBase64?: string
): Promise<NormalizedAiResult | null> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const endpoint = `${cleanBase}/chat/completions`;
  const { systemPrompt, userPrompt } = buildCompliancePrompts(
    textToAnalyze,
    campaignKeyMessage,
    campaignName,
    clientName
  );

  for (const model of models) {
    try {
      const userContent = proofImageBase64
        ? [
            { type: 'text', text: userPrompt },
            { type: 'image_url', image_url: { url: proofImageBase64 } },
          ]
        : userPrompt;

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent },
          ],
          temperature: 0.1,
          max_tokens: 450,
        }),
      });

      if (!resp.ok) continue;

      const data = (await resp.json()) as {
        model?: string;
        choices?: { message?: { content?: string } }[];
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) continue;

      const parsed = extractJsonObject(content);
      if (!parsed) continue;

      const normalized = normalizeAiPayload(parsed);
      if (!normalized) continue;

      return {
        ...normalized,
        modelUsed: data.model?.trim() || model,
      };
    } catch {
      continue;
    }
  }

  return null;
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
): Promise<NormalizedAiResult | null> {
  const { systemPrompt, userPrompt } = buildCompliancePrompts(
    textToAnalyze,
    campaignKeyMessage,
    campaignName,
    clientName
  );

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

      return { ...normalized, modelUsed: model };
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
  const mode: 'fast' | 'deep' = body.mode === 'deep' ? 'deep' : 'fast';
  const deliverable = body.deliverable;
  const campaign = body.campaign;

  if (!deliverable || !campaign) {
    return res.status(400).json({ error: 'Missing deliverable or campaign payload.' });
  }

  const freeModelBaseUrl =
    process.env.FREEMODEL_BASE_URL?.trim() || 'https://freemodel.in/v1';
  const freeModelKey = process.env.FREEMODEL_API_KEY?.trim();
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

  // Tier 1: FreeModel 2-tier OpenAI-compatible router (fast vs deep)
  if (freeModelKey) {
    const modelChain = buildFreeModelChain(mode);
    // Try with image on deep mode when OCR wasn't already run, then fall back to text-only if gateway rejects vision payloads
    const fmResult =
      (await runFreeModelRouter(
        freeModelBaseUrl,
        freeModelKey,
        modelChain,
        combinedText,
        campaign.key_message,
        campaign.name,
        campaign.client,
        mode === 'deep' && !usedVision ? deliverable.proof_image_base64 : undefined
      )) ??
      (mode === 'deep' && !usedVision && deliverable.proof_image_base64
        ? await runFreeModelRouter(
            freeModelBaseUrl,
            freeModelKey,
            modelChain,
            combinedText,
            campaign.key_message,
            campaign.name,
            campaign.client
          )
        : null);

    if (fmResult) {
      return res.status(200).json({
        fallback: false,
        routing_mode: mode,
        ocr_text: ocrText,
        engine_source: usedVision ? 'nvidia_vision_hybrid' : 'freemodel_hybrid',
        modelUsed: fmResult.modelUsed,
        model_used: fmResult.modelUsed,
        ai_checklist: fmResult.ai_checklist,
        sentiment: fmResult.sentiment,
        brand_safety_flag: fmResult.brand_safety_flag,
      });
    }
  }

  // Tier 2: Optional OpenRouter fallback
  if (openRouterKey) {
    const aiResult = await runOpenRouterCompliance(
      openRouterKey,
      combinedText,
      campaign.key_message,
      campaign.name,
      campaign.client
    );

    if (aiResult) {
      return res.status(200).json({
        fallback: false,
        routing_mode: mode,
        ocr_text: ocrText,
        engine_source: usedVision ? 'nvidia_vision_hybrid' : 'openrouter_hybrid',
        modelUsed: aiResult.modelUsed,
        model_used: aiResult.modelUsed,
        ai_checklist: aiResult.ai_checklist,
        sentiment: aiResult.sentiment,
        brand_safety_flag: aiResult.brand_safety_flag,
      });
    }
  }

  // Tier 3: Zero-crash deterministic fallback
  return res.status(200).json({
    fallback: true,
    routing_mode: mode,
    reason:
      !freeModelKey && !openRouterKey
        ? 'No server AI key configured (FREEMODEL_API_KEY / OPENROUTER_API_KEY) — using deterministic local engine.'
        : 'Upstream AI providers unavailable or rate-limited — fell back to deterministic local engine.',
    ocr_text: ocrText,
    modelUsed: 'deterministic-local',
    model_used: 'deterministic-local',
    engine_source: usedVision ? 'nvidia_vision_hybrid' : 'deterministic_local',
  });
}
