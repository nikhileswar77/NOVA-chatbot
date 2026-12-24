import test from 'node:test';
import assert from 'node:assert/strict';
import { AiRouter } from './aiRouter.ts';
import { toOpenAiMessages, trimConversationContext } from './contextManager.ts';
import { classifyProviderError, parseRetryAfterMs } from './errorClassifier.ts';
import { ProviderHealthStore } from './healthStore.ts';
import type { ProviderAdapter, ProviderId, ProviderRequestPayload } from './types.ts';

function makeMockAdapter(
  id: ProviderId,
  model: string,
  configured: boolean,
  impl: (req: ProviderRequestPayload, onDelta: (t: string) => void) => Promise<void>
): ProviderAdapter {
  return {
    id,
    getModel: () => model,
    isConfigured: () => configured,
    async streamChat(req, onDelta) {
      await impl(req, onDelta);
      return {
        modelUsed: model,
        usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
      };
    },
  };
}

function makePayload(text = 'Hello NOVA'): ProviderRequestPayload {
  return {
    messages: [
      { role: 'user', content: 'My name is Kiran.' },
      { role: 'assistant', content: 'Nice to meet you, Kiran!' },
      { role: 'user', content: text },
    ],
    systemInstruction: 'You are NOVA AI.',
    thinkingLevel: 'medium',
    maxOutputTokens: 1024,
    hasImages: false,
    hasDocuments: false,
  };
}

test('1. Gemini works normally when healthy', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async (_req, onDelta) => {
      onDelta('Hi Kiran!');
    }),
    makeMockAdapter('groq', 'llama-3.3-70b-versatile', true, async () => {
      throw new Error('should not be called');
    }),
    makeMockAdapter('openrouter', 'openrouter/free', true, async () => {
      throw new Error('should not be called');
    }),
  ]);

  let text = '';
  let metaProvider = '';
  let fallbackUsed = true;
  const res = await router.routeStream(
    makePayload(),
    'auto',
    {
      onMeta: (m) => {
        metaProvider = m.provider;
        fallbackUsed = m.fallbackUsed;
      },
      onDelta: (d) => {
        text += d;
      },
    },
    { maxInlineDelayMs: 0 }
  );

  assert.equal(res.ok, true);
  assert.equal(metaProvider, 'gemini');
  assert.equal(fallbackUsed, false);
  assert.equal(text, 'Hi Kiran!');
  const geminiSnap = router.getSnapshots().find((s) => s.id === 'gemini')!;
  assert.equal(geminiSnap.successCount, 1);
  assert.equal(geminiSnap.totalTokens, 30);
});

test('2 & 3. Gemini 429 triggers Groq takeover and cools down Gemini respecting Retry-After', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async () => {
      const err = Object.assign(new Error('Too many requests (429)'), {
        status: 429,
        retryAfter: '45',
      });
      throw err;
    }),
    makeMockAdapter('groq', 'llama-3.3-70b-versatile', true, async (req, onDelta) => {
      assert.equal(req.messages[0].content, 'My name is Kiran.');
      assert.equal(req.systemInstruction, 'You are NOVA AI.');
      onDelta('Answered by Groq!');
    }),
    makeMockAdapter('openrouter', 'openrouter/free', true, async () => {
      throw new Error('should not reach openrouter');
    }),
  ]);

  let text = '';
  const res = await router.routeStream(
    makePayload('What is my name?'),
    'auto',
    { onMeta: () => {}, onDelta: (d) => (text += d) },
    { maxInlineDelayMs: 0 }
  );

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.meta.provider, 'groq');
    assert.equal(res.meta.fallbackUsed, true);
    assert.deepEqual(res.meta.attemptedProviders, ['gemini', 'groq']);
  }
  assert.equal(text, 'Answered by Groq!');

  const geminiSnap = router.getSnapshots().find((s) => s.id === 'gemini')!;
  assert.equal(geminiSnap.status, 'cooldown');
  assert.ok(geminiSnap.cooldownUntil && geminiSnap.cooldownUntil > Date.now() + 30_000);
});

test('4 & 5. Gemini 429 and Groq 503 fail over cleanly to OpenRouter free router', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async () => {
      throw Object.assign(new Error('Rate limit reached'), { status: 429 });
    }),
    makeMockAdapter('groq', 'llama-3.3-70b-versatile', true, async () => {
      throw Object.assign(new Error('Service unavailable'), { status: 503 });
    }),
    makeMockAdapter('openrouter', 'openrouter/free', true, async (_req, onDelta) => {
      onDelta('Answered by OpenRouter free!');
    }),
  ]);

  let text = '';
  const res = await router.routeStream(
    makePayload('Test chain'),
    'auto',
    { onMeta: () => {}, onDelta: (d) => (text += d) },
    { maxInlineDelayMs: 0 }
  );

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.meta.provider, 'openrouter');
    assert.equal(res.meta.fallbackUsed, true);
    assert.deepEqual(res.meta.attemptedProviders, ['gemini', 'groq', 'openrouter']);
  }
  assert.equal(text, 'Answered by OpenRouter free!');
});

test('6. All providers unavailable returns clear error with attempted list', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async () => {
      throw Object.assign(new Error('Rate limit'), { status: 429 });
    }),
    makeMockAdapter('groq', 'llama-3.3-70b-versatile', true, async () => {
      throw Object.assign(new Error('Bad gateway'), { status: 502 });
    }),
    makeMockAdapter('openrouter', 'openrouter/free', false, async () => {}),
  ]);

  const res = await router.routeStream(
    makePayload('All down test'),
    'auto',
    { onMeta: () => {}, onDelta: () => {} },
    { maxInlineDelayMs: 0 }
  );

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.failure.code, 'ALL_PROVIDERS_UNAVAILABLE');
    assert.deepEqual(res.failure.attemptedProviders, ['gemini', 'groq']);
    assert.ok(res.failure.message.includes('OPENROUTER_API_KEY'));
  }
});

test('7. Missing optional fallback API keys never disable primary Gemini', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async (_req, onDelta) => {
      onDelta('Works with Gemini only');
    }),
    makeMockAdapter('groq', 'llama-3.3-70b-versatile', false, async () => {}),
    makeMockAdapter('openrouter', 'openrouter/free', false, async () => {}),
  ]);

  const res = await router.routeStream(
    makePayload('Single provider test'),
    'auto',
    { onMeta: () => {}, onDelta: () => {} },
    { maxInlineDelayMs: 0 }
  );
  assert.equal(res.ok, true);
  assert.equal(router.getSnapshots().find((s) => s.id === 'groq')!.status, 'not_configured');
  assert.equal(router.getSnapshots().find((s) => s.id === 'openrouter')!.status, 'not_configured');
});

test('8. Auth error (401) and Invalid request (400) do NOT blindly switch providers', async () => {
  let groqCalled = false;
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async () => {
      throw Object.assign(new Error('API key not valid'), { status: 401 });
    }),
    makeMockAdapter('groq', 'llama-3.3-70b-versatile', true, async () => {
      groqCalled = true;
    }),
  ]);

  const authRes = await router.routeStream(
    makePayload('Auth failure test'),
    'auto',
    { onMeta: () => {}, onDelta: () => {} },
    { maxInlineDelayMs: 0 }
  );
  assert.equal(authRes.ok, false);
  assert.equal(groqCalled, false);
  assert.equal(router.getSnapshots().find((s) => s.id === 'gemini')!.status, 'auth_error');

  const badReq = classifyProviderError(
    Object.assign(new Error('Invalid request payload'), { status: 400 }),
    'Google Gemini',
    'GEMINI_API_KEY'
  );
  assert.equal(badReq.category, 'invalid_request');
  assert.equal(badReq.shouldFallback, false);
});

test('9. Distinguishes daily quota exhaustion from temporary 429 rate limits', () => {
  const daily = classifyProviderError(
    Object.assign(new Error('Exceeded your current quota (requests per day)'), { status: 429 }),
    'Google Gemini',
    'GEMINI_API_KEY'
  );
  assert.equal(daily.category, 'daily_quota_exhausted');
  assert.equal(daily.retryable, false);
  assert.equal(daily.shouldFallback, true);

  const temp = classifyProviderError(
    Object.assign(new Error('Too many requests'), { status: 429 }),
    'Groq',
    'GROQ_API_KEY',
    '25'
  );
  assert.equal(temp.category, 'rate_limit');
  assert.equal(temp.retryable, true);
  assert.equal(temp.retryAfterMs, 25_000);
  assert.equal(parseRetryAfterMs('12'), 12_000);
});

test('10. Context manager preserves roles, trims oversized history, and prevents duplicate user turns', () => {
  const trimmed = trimConversationContext(
    [
      { role: 'user', content: 'First' },
      { role: 'assistant', content: 'Reply 1' },
      { role: 'user', content: 'Repeated' },
      { role: 'user', content: 'Repeated' },
    ],
    10,
    5000
  );
  assert.equal(trimmed.length, 3);
  const openAiMsgs = toOpenAiMessages(trimmed, 'System prompt', false);
  assert.equal(openAiMsgs[0].role, 'system');
  assert.equal(openAiMsgs[1].role, 'user');
  assert.equal(openAiMsgs[2].role, 'assistant');
  assert.equal(openAiMsgs[3].role, 'user');
});

test('11. Request deduplication blocks identical rapid duplicate submissions', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async (_req, onDelta) => {
      onDelta('ok');
    }),
  ]);
  const p = makePayload('Same exact prompt');
  const r1 = await router.routeStream(p, 'auto', { onMeta: () => {}, onDelta: () => {} });
  const r2 = await router.routeStream(p, 'auto', { onMeta: () => {}, onDelta: () => {} });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.equal(r2.failure.code, 'DUPLICATE_REQUEST');
});

test('12. Usage daily request limit skips exhausted provider and reset restores it', () => {
  const store = new ProviderHealthStore({ gemini: { dailyRequestLimit: 2 } });
  store.recordSuccess('gemini');
  store.recordSuccess('gemini');
  assert.equal(store.getStatus('gemini', true), 'limit_reached');

  store.resetProviderHealth('gemini');
  store.updateLimits('gemini', { dailyRequestLimit: 10 });
  assert.equal(store.getStatus('gemini', true), 'ready');
});

test('13. Emits connecting -> thinking -> responding processing states with provider name', async () => {
  const statuses: Array<{ status: string; provider?: string; providerName?: string }> = [];
  const router = new AiRouter([
    {
      id: 'openrouter',
      getModel: () => 'openrouter/free',
      isConfigured: () => true,
      async streamChat(_req, onDelta, onStatus) {
        onStatus?.('thinking');
        onDelta('Hello from OpenRouter');
        return { modelUsed: 'openrouter/free' };
      },
    },
  ]);

  const result = await router.routeStream(
    makePayload('Status sequence check'),
    'openrouter',
    {
      onMeta: () => {},
      onDelta: () => {},
      onStatus: (status, provider, providerName) => {
        statuses.push({ status, provider, providerName });
      },
    }
  );

  assert.equal(result.ok, true);
  assert.deepEqual(
    statuses.map((s) => s.status),
    ['connecting', 'thinking', 'responding']
  );
  assert.equal(statuses[0].provider, 'openrouter');
  assert.equal(statuses[0].providerName, 'OpenRouter');
});

test('14. Returns verified model, responseTimeMs, connectionStatus, and fallbackHistory diagnostics', async () => {
  const router = new AiRouter([
    makeMockAdapter('gemini', 'gemini-helium', true, async () => {
      throw Object.assign(new Error('Rate limit exceeded'), { status: 429 });
    }),
    {
      id: 'openrouter',
      getModel: () => 'openrouter/free',
      isConfigured: () => true,
      async streamChat(_req, onDelta) {
        onDelta('Resolved model response');
        return { modelUsed: 'nvidia/nemotron-test:free' };
      },
    },
  ]);

  const result = await router.routeStream(
    makePayload('Diagnostics metadata test'),
    'auto',
    { onMeta: () => {}, onDelta: () => {} },
    { maxInlineDelayMs: 0 }
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.meta.provider, 'openrouter');
    assert.equal(result.meta.providerName, 'OpenRouter');
    assert.equal(result.meta.model, 'nvidia/nemotron-test:free');
    assert.equal(result.meta.configuredModel, 'openrouter/free');
    assert.equal(result.meta.modelSource, 'api_response');
    assert.equal(result.meta.connectionStatus, 'connected');
    assert.equal(result.meta.fallbackUsed, true);
    assert.ok(result.meta.responseTimeMs >= 1);
    assert.ok(result.meta.fallbackTrail.some((e) => e.provider === 'gemini' && e.outcome === 'failed'));
    assert.ok(result.meta.fallbackTrail.some((e) => e.provider === 'openrouter' && e.outcome === 'succeeded'));
  }

  const diag = router.getDiagnostics();
  assert.equal(diag.activeProviderId, 'openrouter');
  assert.equal(diag.activeProviderName, 'OpenRouter');
  assert.equal(diag.activeModel, 'nvidia/nemotron-test:free');
  assert.equal(diag.activeModelSource, 'api_response');
  assert.equal(diag.connectionStatus, 'connected');
  assert.ok(typeof diag.lastResponseTimeMs === 'number' && diag.lastResponseTimeMs >= 1);
  assert.equal(diag.fallbackHistory.length, 1);
  assert.equal(diag.fallbackHistory[0].fromProvider, 'gemini');
  assert.equal(diag.fallbackHistory[0].toProvider, 'openrouter');
  assert.equal(diag.fallbackHistory[0].succeeded, true);
});


