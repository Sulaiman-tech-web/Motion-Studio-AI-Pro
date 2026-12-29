import express, { NextFunction, Request, Response, Router } from 'express';

const UPSTREAM = 'https://gen.pollinations.ai/v1';
const TEXT_MODEL = 'openai/gpt-5.4-mini';
const VOICE_MODEL = 'microsoft/mai-voice-2.1-flash';
const IMAGE_MODELS: Record<string, string> = {
  fast: 'black-forest-labs/flux.1-schnell',
  balanced: 'tongyi-mai/z-image-turbo',
  quality: 'black-forest-labs/flux.1.1-pro',
  max: 'black-forest-labs/flux.1.1-pro'
};
const IMAGE_SIZES: Record<string, string> = {
  '16:9': '1344x768',
  '9:16': '768x1344',
  '1:1': '1024x1024',
  '4:5': '896x1120'
};

const PLATFORMS = ['TikTok', 'Instagram Reels', 'YouTube', 'Landscape Ad', 'Omni-channel'];
const PHASES = ['Hook', 'Feature', 'Experience', 'CTA'];
const TRANSITIONS = ['cut', 'fade', 'slide', 'zoom', 'whoosh'];
const BRIEF_TEXT = [
  'projectObjective', 'product', 'audience', 'visualStyle', 'brandPersonality', 'keyMessage',
  'cta', 'voiceStyle', 'musicStyle', 'requiredAssets', 'restrictions'
];
const SCENE_TEXT = [
  'title', 'visualDescription', 'cameraDirection', 'voiceover', 'onScreenText', 'brollPrompt', 'musicDirection'
];

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const text = (value: unknown, field: string, max: number): string => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) throw new ApiError(400, `"${field}" is required.`);
  if (trimmed.length > max) throw new ApiError(400, `"${field}" is longer than ${max} characters.`);
  return trimmed;
};

const optionalText = (value: unknown, field: string, max: number) => (value ? text(value, field, max) : '');

const oneOf = <T,>(options: Record<string, T>, value: unknown, field: string): T => {
  if (typeof value !== 'string' || !Object.hasOwn(options, value)) throw new ApiError(400, `"${field}" is not valid.`);
  return options[value];
};

const UPSTREAM_ERRORS: Record<number, [number, string]> = {
  400: [422, 'The AI service rejected this request. Try a different prompt.'],
  401: [502, 'The AI service rejected the API key.'],
  402: [503, 'The AI account balance or key budget is used up.'],
  403: [502, 'The API key has no access to this AI model.'],
  429: [429, 'The AI service is busy. Try again in a minute.']
};

// Credits live in Postgres. The functions run as the signed-in user, so this server needs no admin key.
const callDatabase = async (fn: string, args: object, authorization: string) => {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env;
  if (!url || !key) throw new ApiError(503, 'Accounts are not set up. Set the VITE_SUPABASE_ variables on the server.');
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: authorization },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000)
  });
  const result = await res.json().catch(() => null);
  if (res.ok) return result;
  if (res.status === 401 || res.status === 403) throw new ApiError(401, 'Sign in again to use AI tools.');
  if (result?.message === 'insufficient_credits') throw new ApiError(402, 'You do not have enough credits.');
  console.error('Database error', fn, res.status, result);
  throw new ApiError(502, 'Your credits could not be checked. Try again.');
};

interface Generation<T> {
  kind: string; // price in the ai_prices table
  run: () => Promise<T>;
}

// Charges first, so parallel requests cannot overspend, and returns the credits when the AI fails
const runCharged = async <T,>({ kind, run }: Generation<T>, authorization: string): Promise<T> => {
  const id = await callDatabase('start_generation', { p_kind: kind }, authorization);
  let result: T;
  try {
    result = await run();
  } catch (err) {
    // If this fails too, the database returns the credits itself after 10 minutes
    await callDatabase('finish_generation', { p_id: id, p_success: false }, authorization).catch((refundErr) =>
      console.error('Refund failed', id, refundErr)
    );
    throw err;
  }
  const isPaid = await callDatabase('finish_generation', { p_id: id, p_success: true }, authorization);
  if (!isPaid) throw new ApiError(409, 'This request was already cancelled. Try again.');
  return result;
};

const callUpstream = async (path: string, body: object): Promise<globalThis.Response> => {
  const key = process.env.POLLINATIONS_API_KEY;
  if (!key) throw new ApiError(503, 'AI is not set up. Set POLLINATIONS_API_KEY on the server.');
  const res = await fetch(`${UPSTREAM}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000)
  });
  if (!res.ok) {
    console.error('AI upstream error', path, res.status, (await res.text()).slice(0, 500));
    const [status, message] = UPSTREAM_ERRORS[res.status] ?? [502, 'The AI service failed. Try again.'];
    throw new ApiError(status, message);
  }
  return res;
};

const stringProps = (fields: string[]) => Object.fromEntries(fields.map((f) => [f, { type: 'string' }]));
const objectSchema = (properties: Record<string, object>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
});

const generateJson = async (system: string, user: string, schema: object) => {
  const res = await callUpstream('/chat/completions', {
    model: TEXT_MODEL,
    reasoning_effort: 'low',
    max_completion_tokens: 4000,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } }
  });
  try {
    return JSON.parse((await res.json()).choices[0].message.content);
  } catch {
    throw new ApiError(502, 'The AI service returned an unreadable answer. Try again.');
  }
};

const LANGUAGE_RULE = 'Write every text value in the language of the user input.';

const generateBrief = (body: any) => {
  const prompt = text(body.prompt, 'prompt', 2000);
  const brandTone = optionalText(body.brandTone, 'brandTone', 500);
  const run = async () => {
    const brief = await generateJson(
      `You are a creative director who writes briefs for short video ads. ${LANGUAGE_RULE} ` +
        'Keep each value under 25 words. Never invent prices, statistics, awards or contact details.',
      brandTone ? `${prompt}\n\nBrand tone: ${brandTone}` : prompt,
      objectSchema({
        ...stringProps(BRIEF_TEXT),
        platform: { type: 'string', enum: PLATFORMS },
        aspectRatio: { type: 'string', enum: Object.keys(IMAGE_SIZES) },
        duration: { type: 'number', description: 'Length in seconds, 5 to 60. Use 15 if not stated.' }
      })
    );
    return { ...brief, duration: Math.min(60, Math.max(5, Math.round(brief.duration))) };
  };
  return { kind: 'brief', run };
};

// The model only suggests scene lengths: scale them so the scenes fill the brief exactly, without gaps
export const layOutScenes = <T extends { seconds: number }>(scenes: T[], duration: number) => {
  const lengths = scenes.map((s) => Math.max(0.5, s.seconds || 0));
  const total = lengths.reduce((a, b) => a + b, 0);
  let elapsed = 0;
  return scenes.map(({ seconds: _, ...scene }, i) => {
    const startSec = Math.round((elapsed / total) * duration * 10) / 10;
    elapsed += lengths[i];
    return { ...scene, sceneNumber: i + 1, startSec, endSec: Math.round((elapsed / total) * duration * 10) / 10 };
  });
};

const generateStoryboard = (body: any) => {
  const { duration } = body;
  if (typeof duration !== 'number' || !(duration >= 3 && duration <= 180)) {
    throw new ApiError(400, 'The brief duration must be between 3 and 180 seconds.');
  }
  const brief = Object.fromEntries(BRIEF_TEXT.map((f) => [f, optionalText(body[f], f, 1000)]));
  const run = async () => {
    const { scenes } = await generateJson(
      `You are a storyboard artist for short video ads. ${LANGUAGE_RULE} ` +
        'Plan 3 to 8 scenes that start with a Hook and end with a CTA. ' +
        'onScreenText has at most 5 words. voiceover must be speakable within its scene (2.5 words per second). ' +
        'visualDescription describes one still image, in English, without any text in it.',
      JSON.stringify({ ...brief, durationSeconds: duration }),
      objectSchema({
        scenes: {
          type: 'array',
          items: objectSchema({
            ...stringProps(SCENE_TEXT),
            phase: { type: 'string', enum: PHASES },
            transition: { type: 'string', enum: TRANSITIONS },
            seconds: { type: 'number' }
          })
        }
      })
    );
    if (!Array.isArray(scenes) || scenes.length === 0) throw new ApiError(502, 'The AI service returned no scenes. Try again.');
    return layOutScenes(scenes, duration);
  };
  return { kind: 'storyboard', run };
};

const generateImage = (body: any) => {
  const prompt = text(body.prompt, 'prompt', 2000);
  const avoid = optionalText(body.negativePrompt, 'negativePrompt', 500);
  if (!Number.isInteger(body.seed) || body.seed < 0 || body.seed > 2147483647) throw new ApiError(400, '"seed" is not valid.');
  const request = {
    model: oneOf(IMAGE_MODELS, body.quality, 'quality'),
    size: oneOf(IMAGE_SIZES, body.aspectRatio, 'aspectRatio'),
    prompt: avoid ? `${prompt}. Avoid: ${avoid}` : prompt,
    seed: body.seed
  };
  const run = async () => {
    const image = (await (await callUpstream('/images/generations', request)).json())?.data?.[0];
    if (!image?.b64_json) throw new ApiError(502, 'The AI service returned no image. Try again.');
    return { type: image.media_type || 'image/jpeg', data: Buffer.from(image.b64_json, 'base64') };
  };
  return { kind: `image_${body.quality}`, run };
};

const generateVoice = (body: any) => {
  const voice = text(body.voice, 'voice', 40);
  if (!/^[a-z]{2}-[A-Z]{2}-[A-Za-z]+$/.test(voice)) throw new ApiError(400, '"voice" is not valid.');
  const request = { model: VOICE_MODEL, voice, input: text(body.script, 'script', 2000), response_format: 'mp3' };
  const run = async () => {
    const res = await callUpstream('/audio/speech', request);
    return { type: 'audio/mpeg', data: Buffer.from(await res.arrayBuffer()) };
  };
  return { kind: 'voice', run };
};

// Every call costs real money, so on top of the credits both a single visitor and the whole day are capped.
// shortcut: counters live in this process, move them to a shared store when running more than one instance
const createLimiter = () => {
  const perMinute = Number(process.env.AI_LIMIT_PER_MINUTE) || 10;
  const perDay = Number(process.env.AI_LIMIT_PER_DAY) || 300;
  const hits = new Map<string, number>();
  let minute = 0;
  let day = 0;
  let dayHits = 0;
  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    if (Math.floor(now / 60_000) !== minute) {
      minute = Math.floor(now / 60_000);
      hits.clear();
    }
    if (Math.floor(now / 86_400_000) !== day) {
      day = Math.floor(now / 86_400_000);
      dayHits = 0;
    }
    const ip = req.ip ?? '';
    const count = (hits.get(ip) ?? 0) + 1;
    hits.set(ip, count);
    if (count > perMinute) return next(new ApiError(429, 'Too many AI requests. Wait a minute.'));
    if (dayHits >= perDay) return next(new ApiError(429, 'The daily AI limit is reached. Try again tomorrow.'));
    dayHits++;
    next();
  };
};

export const createAiRouter = (): Router => {
  const router = Router();
  // JSON only: other sites cannot send it from a browser without a CORS preflight, which is never allowed
  router.use(createLimiter(), express.json({ limit: '32kb' }));

  const route = <T,>(path: string, prepare: (body: any) => Generation<T>, send: (res: Response, result: T) => void) =>
    router.post(path, async (req, res, next) => {
      try {
        const { authorization } = req.headers;
        if (!authorization) throw new ApiError(401, 'Sign in to use AI tools.');
        send(res, await runCharged(prepare(req.body ?? {}), authorization));
      } catch (err) {
        next(err);
      }
    });
  const sendJson = (res: Response, result: object) => res.json(result);
  const sendFile = (res: Response, { type, data }: { type: string; data: Buffer }) => res.type(type).send(data);

  route('/brief', generateBrief, sendJson);
  route('/storyboard', generateStoryboard, sendJson);
  route('/image', generateImage, sendFile);
  route('/voice', generateVoice, sendFile);

  router.use((_req, _res, next) => next(new ApiError(404, 'Unknown AI endpoint.')));
  router.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
    if (err?.name === 'TimeoutError') return res.status(504).json({ error: 'The AI service took too long. Try again.' });
    // Body parser errors (malformed or oversized JSON)
    if (err?.status >= 400 && err?.status < 500) return res.status(err.status).json({ error: 'The request is not valid.' });
    console.error('AI request failed', err);
    res.status(502).json({ error: 'The AI service could not be reached.' });
  });
  return router;
};
