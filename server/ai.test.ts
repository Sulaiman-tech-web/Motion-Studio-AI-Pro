import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import { createAiRouter, layOutScenes } from './ai';

const realFetch = globalThis.fetch;
let upstream: () => Response;
let startGeneration: () => Response;
let calls: string[] = [];
let server: ReturnType<ReturnType<typeof express>['listen']>;

const post = (path: string, body: object, headers: Record<string, string> = { Authorization: 'Bearer user-token' }) =>
  realFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });

before(async () => {
  process.env.POLLINATIONS_API_KEY = 'secret-key';
  process.env.VITE_SUPABASE_URL = 'https://db.test';
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'public-key';
  process.env.AI_LIMIT_PER_MINUTE = '8';
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (!String(url).startsWith('https://db.test')) {
      calls.push('ai');
      return upstream();
    }
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer user-token');
    if (String(url).endsWith('/start_generation')) {
      calls.push(`charge ${body.p_kind}`);
      return startGeneration();
    }
    calls.push(body.p_success ? 'keep' : 'refund');
    return Response.json(true);
  };
  server = express().use(createAiRouter()).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

test('scenes fill the whole duration without gaps, whatever lengths the model returns', () => {
  const scenes = layOutScenes([{ seconds: 9 }, { seconds: 0 }, { seconds: 4 }], 15);
  assert.equal(scenes[0].startSec, 0);
  assert.equal(scenes[2].endSec, 15);
  scenes.slice(1).forEach((s, i) => assert.equal(s.startSec, scenes[i].endSec));
  assert.ok(scenes.every((s) => s.endSec > s.startSec));
});

test('AI requests are validated, charged, refunded on failure and limited', async (t) => {
  t.mock.method(console, 'error', () => {});
  const image = { prompt: 'x', seed: 1, quality: 'fast', aspectRatio: '1:1' };
  const okImage = () => Response.json({ data: [{ b64_json: 'aGk=', media_type: 'image/png' }] });
  startGeneration = () => Response.json('generation-id');
  upstream = okImage;

  // Neither charged nor sent to the AI
  assert.equal((await post('/image', image, {})).status, 401);
  for (const bad of [{ ...image, prompt: ' ' }, { ...image, quality: 'constructor' }, { ...image, seed: 1.5 }]) {
    assert.equal((await post('/image', bad)).status, 400);
  }
  assert.deepEqual(calls, []);

  const ok = await post('/image', image);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.equal(await ok.text(), 'hi');
  assert.deepEqual(calls, ['charge image_fast', 'ai', 'keep']);

  calls = [];
  upstream = () => new Response('key secret-key is invalid', { status: 401 });
  const rejected = await post('/image', image);
  assert.equal(rejected.status, 502);
  assert.doesNotMatch(await rejected.text(), /secret-key/);
  assert.deepEqual(calls, ['charge image_fast', 'ai', 'refund']);

  calls = [];
  startGeneration = () => Response.json({ message: 'insufficient_credits' }, { status: 400 });
  assert.equal((await post('/image', image)).status, 402);
  assert.deepEqual(calls, ['charge image_fast']);

  startGeneration = () => Response.json({ message: 'daily_limit' }, { status: 400 });
  assert.match(await (await post('/image', image)).text(), /daily AI limit/);

  calls = [];
  assert.equal((await post('/image', image)).status, 429);
  assert.deepEqual(calls, []);
});
