import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import { createAiRouter, layOutScenes } from './ai';

const realFetch = globalThis.fetch;
let upstream: () => Response;
let upstreamCalls = 0;
let server: ReturnType<ReturnType<typeof express>['listen']>;

const post = (path: string, body: object) =>
  realFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

before(async () => {
  process.env.POLLINATIONS_API_KEY = 'secret-key';
  process.env.AI_LIMIT_PER_MINUTE = '6';
  globalThis.fetch = async () => {
    upstreamCalls++;
    return upstream();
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

test('invalid input never reaches the paid service, its errors stay generic, and visitors are limited', async (t) => {
  t.mock.method(console, 'error', () => {});
  const image = { prompt: 'x', seed: 1, quality: 'fast', aspectRatio: '1:1' };

  for (const bad of [{ ...image, prompt: ' ' }, { ...image, quality: 'constructor' }, { ...image, seed: 1.5 }]) {
    assert.equal((await post('/image', bad)).status, 400);
  }
  assert.equal(upstreamCalls, 0);

  upstream = () => new Response('key secret-key is invalid', { status: 401 });
  const rejected = await post('/image', image);
  assert.equal(rejected.status, 502);
  assert.doesNotMatch(await rejected.text(), /secret-key/);

  upstream = () => Response.json({ data: [{ b64_json: 'aGk=', media_type: 'image/png' }] });
  const ok = await post('/image', image);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.equal(await ok.text(), 'hi');

  await post('/image', image);
  const calls = upstreamCalls;
  assert.equal((await post('/image', image)).status, 429);
  assert.equal(upstreamCalls, calls);
});
