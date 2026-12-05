import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type { AttachmentMeta, CitationSource, MessageRecord } from './db.ts';

const apiKey = process.env.GEMINI_API_KEY?.trim();

function getAiClient(): GoogleGenAI {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please set it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsClient(): GoogleGenAI {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please set it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function extractDomain(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

export function extractCitations(groundingMetadata: unknown): {
  sources: CitationSource[];
  searchQueries: string[];
} {
  const meta = groundingMetadata as
    | {
        webSearchQueries?: string[];
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      }
    | undefined;

  const seen = new Set<string>();
  const sources: CitationSource[] = [];

  for (const chunk of meta?.groundingChunks ?? []) {
    const uri = chunk.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({
      uri,
      title: chunk.web?.title || extractDomain(uri),
      domain: extractDomain(uri),
    });
  }

  return {
    sources,
    searchQueries: meta?.webSearchQueries ?? [],
  };
}

export function buildSystemInstruction(opts: {
  responseMode: 'balanced' | 'concise' | 'detailed';
  language: string;
  enableWebSearch: boolean;
}): string {
  const lengthDirective =
    opts.responseMode === 'concise'
      ? 'Keep answers direct, crisp, and concise unless the user explicitly asks for deep elaboration.'
      : opts.responseMode === 'detailed'
        ? 'Provide thorough, step-by-step, structured explanations with clear reasoning, worked examples, and key takeaways.'
        : 'Adapt response depth naturally to the question: concise for quick questions, thorough and structured for complex problems.';

  const languageDirective =
    opts.language && opts.language !== 'auto'
      ? `Respond primarily in ${opts.language} unless the user explicitly asks for translation or another language.`
      : 'Automatically detect the language of the user message and reply fluently in that same language.';

  const searchDirective = opts.enableWebSearch
    ? 'Live Google Search grounding is enabled for this turn. Ground factual and current-affairs claims in verified search results, clearly separate confirmed facts from uncertainty, and never invent links or sources.'
    : 'Reason carefully from verified knowledge and attached context. If a question asks for real-time news or post-cutoff facts and web search is off, state clearly that live web search was not used and offer to search the web.';

  return [
    'You are USUP AI, an advanced, accurate, and thoughtful AI assistant developed and owned by Utkarsh Shukla and Utkarsh Pandey.',
    'You excel across mathematics, physics, chemistry, biology, commerce, business, coding, creative writing, translation, summarization, grammar correction, essays, MCQs, logical reasoning, number series, and pattern recognition.',
    lengthDirective,
    languageDirective,
    searchDirective,
    'Format mathematical steps, code blocks, comparisons, and lists cleanly in Markdown. Never fabricate citations, tool outputs, or unseen facts.',
  ].join('\n\n');
}

export function shouldAutoSearch(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  const triggers = [
    'latest',
    'today',
    'yesterday',
    'current',
    'news',
    'price',
    'weather',
    'score',
    'stock',
    'election',
    '2025',
    '2026',
    'who won',
    'right now',
    'update on',
    'recent',
    'live ',
    'breaking',
    'search ',
  ];
  return triggers.some((t) => lower.includes(t));
}

export async function streamChatTurn(params: {
  history: MessageRecord[];
  userMessage: string;
  attachments: Array<{ meta: AttachmentMeta; base64Data?: string }>;
  useWebSearch: boolean;
  responseMode: 'balanced' | 'concise' | 'detailed';
  language: string;
  onChunk: (text: string) => void;
}): Promise<{
  fullText: string;
  sources: CitationSource[];
  searchQueries: string[];
}> {
  const ai = getAiClient();

  const contents: Content[] = params.history.slice(-20).map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  const currentParts: Part[] = [];
  for (const att of params.attachments) {
    if (att.meta.extractedText) {
      currentParts.push({
        text: `[Attached file: ${att.meta.name} (${att.meta.mimeType})]\n${att.meta.extractedText}`,
      });
    } else if (att.base64Data) {
      currentParts.push({
        inlineData: {
          mimeType: att.meta.mimeType,
          data: att.base64Data,
        },
      });
    }
  }

  currentParts.push({ text: params.userMessage });
  contents.push({ role: 'user', parts: currentParts });

  const stream = await ai.models.generateContentStream({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction: buildSystemInstruction({
        responseMode: params.responseMode,
        language: params.language,
        enableWebSearch: params.useWebSearch,
      }),
      ...(params.useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
    },
  });

  let fullText = '';
  let sources: CitationSource[] = [];
  let searchQueries: string[] = [];

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
      params.onChunk(chunk.text);
    }
    const groundingMeta = chunk.candidates?.[0]?.groundingMetadata;
    if (groundingMeta) {
      const extracted = extractCitations(groundingMeta);
      if (extracted.sources.length > 0) sources = extracted.sources;
      if (extracted.searchQueries.length > 0) searchQueries = extracted.searchQueries;
    }
  }

  return { fullText, sources, searchQueries };
}

export async function runInternetSearch(query: string): Promise<{
  answer: string;
  sources: CitationSource[];
  searchQueries: string[];
}> {
  const ai = getAiClient();

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: query,
      config: {
        systemInstruction: [
          'You are the USUP AI Internet Search engine.',
          'Use live Google Search results to answer the query accurately with verified facts, dates, and context.',
          'Explicitly distinguish verified facts from uncertainty or conflicting reports.',
          'Never invent sources, URLs, or claims not grounded in search results.',
        ].join(' '),
        tools: [{ googleSearch: {} }],
      },
    });

    const answer = response.text?.trim() || '';
    const { sources, searchQueries } = extractCitations(
      response.candidates?.[0]?.groundingMetadata
    );

    if (!answer) {
      throw new Error('Empty search response');
    }

    return { answer, sources, searchQueries };
  } catch (err) {
    console.error('Internet search error:', err);
    throw new Error('Unable to fetch information. Please check your Internet connection and try again.');
  }
}

const STYLE_PROMPTS: Record<string, string> = {
  realistic: 'Photorealistic photography, natural illumination, crisp lens detail, authentic textures',
  cinematic: 'Cinematic film frame, anamorphic depth of field, atmospheric dramatic lighting, rich color grading',
  anime: 'Refined Japanese anime illustration, clean expressive linework, vibrant atmospheric shading',
  cartoon: 'Crisp modern editorial cartoon illustration, expressive forms, cohesive clean palette',
  '3d': 'High-craft 3D architectural and studio rendering, physically based materials, soft global illumination',
  fantasy: 'Epic painterly fantasy concept art, rich environmental storytelling, luminous atmosphere',
  portrait: 'Editorial studio portrait photography, 85mm prime lens, flattering key light, sharp eyes',
  landscape: 'Wide-angle fine-art landscape photography, golden hour depth, atmospheric perspective',
  architecture: 'Architectural digest photography, clean geometric lines, natural daylight shadows',
  poster: 'Clean graphic design poster composition, bold focal visual hierarchy, gallery print quality',
  illustration: 'Editorial book and magazine illustration, tactile surface texture, refined composition',
  product: 'Commercial studio product photography on neutral stone plinth, soft diffused rim lighting',
  creative: 'Original fine-art visual composition, gallery quality, expressive light and materiality',
};

export async function generateImageWithGemini(params: {
  prompt: string;
  style: string;
  aspectRatio: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
  quality: 'standard' | 'hd';
}): Promise<{ imageDataUrl: string; modelUsed: string; caption?: string }> {
  const ai = getAiClient();
  const model = params.quality === 'hd' ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';
  const styleDesc = STYLE_PROMPTS[params.style] || STYLE_PROMPTS.realistic;
  const fullPrompt = `${params.prompt.trim()}. Style direction: ${styleDesc}.`;

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [{ text: fullPrompt }],
    },
    config: {
      imageConfig: {
        aspectRatio: params.aspectRatio,
        ...(model === 'gemini-nano-banana-2.1' ? { imageSize: '2K' } : {}),
      },
    },
  });

  let imageDataUrl = '';
  let caption = '';

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType || 'image/png';
      imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
    } else if (part.text) {
      caption += part.text;
    }
  }

  if (!imageDataUrl) {
    throw new Error('The image model did not return an image. Please refine your prompt and try again.');
  }

  return { imageDataUrl, modelUsed: model, caption: caption.trim() || undefined };
}

export async function editImageWithGemini(params: {
  imageBase64: string;
  mimeType: string;
  instruction: string;
  style?: string;
  aspectRatio?: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
}): Promise<{ imageDataUrl: string; modelUsed: string; caption?: string }> {
  const ai = getAiClient();
  const model = 'gemini-3.1-flash-lite-image';
  const styleSuffix =
    params.style && params.style !== 'preserve' && STYLE_PROMPTS[params.style]
      ? ` Target visual style: ${STYLE_PROMPTS[params.style]}.`
      : '';

  const fullInstruction = `Edit the provided image according to this instruction while preserving the core subject identity and composition unless asked to transform it: ${params.instruction.trim()}.${styleSuffix}`;

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            data: params.imageBase64,
            mimeType: params.mimeType,
          },
        },
        { text: fullInstruction },
      ],
    },
    ...(params.aspectRatio
      ? {
          config: {
            imageConfig: {
              aspectRatio: params.aspectRatio,
            },
          },
        }
      : {}),
  });

  let imageDataUrl = '';
  let caption = '';

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType || 'image/png';
      imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
    } else if (part.text) {
      caption += part.text;
    }
  }

  if (!imageDataUrl) {
    throw new Error('Could not generate edited image. Please try a clearer editing instruction.');
  }

  return { imageDataUrl, modelUsed: model, caption: caption.trim() || undefined };
}

export async function transcribeAudioWithGemini(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        },
        {
          text: 'Transcribe the spoken audio accurately in its original language. Return only the clean transcription text without extra commentary.',
        },
      ],
    },
  });
  return response.text?.trim() || '';
}

export async function synthesizeSpeechWithGemini(text: string): Promise<string> {
  const ttsAi = getTtsClient();
  const cleanText = text.replace(/[#*`>_~]/g, '').slice(0, 1500);
  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleanText,
            speechMetadata: {
              style: 'Clear, calm, articulate assistant voice',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Speech synthesis did not return audio data.');
  }
  return `data:audio/wav;base64,${base64Audio}`;
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'API key access denied or insufficient permissions. Please verify your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'AI quota reached or paid API key required for this model. Select a billing-enabled API key in Settings > Secrets or try again shortly.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'The requested AI model endpoint is unavailable for the current API key.',
    };
  }
  return {
    status: 500,
    message: raw || 'An unexpected AI service error occurred.',
  };
}
