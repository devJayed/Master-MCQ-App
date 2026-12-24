const { ApiError, GoogleGenAI } = require('@google/genai');
const { setTimeout: delay } = require('node:timers/promises');

class AiProviderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const providers = {
  gemini: {
    name: 'Gemini',
    keyEnv: 'GEMINI_API_KEY',
    create({ apiKey }) {
      const client = new GoogleGenAI({
        apiKey,
        vertexai: false,
        httpOptions: { retryOptions: { attempts: 1 } },
      });
      return async ({ model, instructions, images, text, schema, signal }) => {
        const parts = images.map(({ mimeType, data }) => ({ inlineData: { mimeType, data } }));
        if (text) parts.push({ text });
        const result = await client.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: instructions,
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
            maxOutputTokens: 24000,
            abortSignal: signal,
          },
        });
        if (result.candidates?.[0]?.finishReason !== 'STOP' || !result.text) {
          throw new AiProviderError(502, 'Gemini did not return a complete analysis.');
        }
        return result.text;
      };
    },
  },
  openai: {
    name: 'OpenAI',
    keyEnv: 'OPENAI_API_KEY',
    create({ apiKey }) {
      return async ({ model, instructions, images, text, schema, schemaName, signal }) => {
        const content = images.map(({ mimeType, data }) => ({
          type: 'input_image',
          image_url: `data:${mimeType};base64,${data}`,
          detail: 'high',
        }));
        if (text) content.push({ type: 'input_text', text });
        const response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify({
            model,
            store: false,
            max_output_tokens: 24000,
            instructions,
            input: [{ role: 'user', content }],
            text: { format: { type: 'json_schema', name: schemaName, strict: true, schema } },
          }),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw Object.assign(new Error('OpenAI request failed.'), {
            status: response.status,
            code: payload?.error?.code ?? payload?.error?.type,
            retryAfter: response.headers.get('retry-after'),
          });
        }
        const result = await response.json();
        const parts = result.output
          ?.filter(({ type }) => type === 'message')
          .flatMap(({ content: items }) => items);
        const output = parts?.filter(({ type }) => type === 'output_text');
        if (
          result.status !== 'completed' ||
          parts?.some(({ type }) => type === 'refusal') ||
          output?.length !== 1
        ) {
          throw new AiProviderError(502, 'OpenAI did not return a complete analysis.');
        }
        return output[0].text;
      };
    },
  },
};

function providerError(error, name) {
  switch (Number(error.status)) {
    case 401:
    case 403:
      return new AiProviderError(
        503,
        `${name} denied access. Check the API key and project permissions.`
      );
    case 404:
      return new AiProviderError(
        503,
        `The configured ${name} model is unavailable to this project.`
      );
    case 429:
      return new AiProviderError(
        503,
        `${name} rate or quota limit reached. Check project quota or try again later.`
      );
    default:
      return new AiProviderError(502, `${name} could not complete the analysis. Please try again.`);
  }
}

function normalizeGeminiError(error) {
  if (!(error instanceof ApiError) || ![400, 429].includes(error.status)) return error;
  let details;
  try {
    details = JSON.parse(error.message)?.error?.details;
  } catch {
    return error;
  }
  if (!Array.isArray(details)) return error;
  if (details.some((detail) => detail?.reason === 'API_KEY_INVALID')) return { status: 401 };
  const retryInfo = details.find(
    (detail) => detail?.['@type'] === 'type.googleapis.com/google.rpc.RetryInfo'
  );
  const retryAfter = /^\d+(?:\.\d+)?s$/.test(retryInfo?.retryDelay)
    ? retryInfo.retryDelay.slice(0, -1)
    : undefined;
  return { status: error.status, retryAfter };
}

function retryDelay(error) {
  if (![429, 500, 502, 503, 504].includes(Number(error.status))) return null;
  if (!error.retryAfter) return 750;
  const seconds = Number(error.retryAfter);
  const milliseconds = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(error.retryAfter) - Date.now();
  return Number.isFinite(milliseconds) && milliseconds > 5000
    ? null
    : Math.max(750, milliseconds || 0);
}

function createAiProvider() {
  const id = process.env.AI_PROVIDER?.trim().toLowerCase() || 'gemini';
  if (!Object.hasOwn(providers, id)) {
    throw new AiProviderError(503, 'Set AI_PROVIDER to gemini or openai on the API server.');
  }
  const provider = providers[id];
  const apiKey = process.env[provider.keyEnv]?.trim();
  if (!apiKey) {
    throw new AiProviderError(
      503,
      `${provider.name} is not configured. Set ${provider.keyEnv} on the API server.`
    );
  }

  const generate = provider.create({ apiKey });
  return {
    id,
    async generateJson(options) {
      const { signal } = options;
      try {
        for (let attempt = 0; ; attempt += 1) {
          signal?.throwIfAborted();
          try {
            return JSON.parse(await generate(options));
          } catch (failure) {
            const error = id === 'gemini' ? normalizeGeminiError(failure) : failure;
            if (signal?.aborted || error instanceof AiProviderError) throw error;
            if (['credit_balance_exhausted', 'insufficient_quota'].includes(error.code)) {
              throw new AiProviderError(
                503,
                `The ${provider.name} API account has no available quota. Check API billing and usage limits before retrying.`
              );
            }
            const wait = retryDelay(error);
            if (attempt > 0 || wait === null) throw providerError(error, provider.name);
            await delay(wait, undefined, { signal });
          }
        }
      } catch (error) {
        if (signal?.aborted) {
          throw new AiProviderError(504, 'Question paper analysis timed out. Try fewer pages.');
        }
        throw error;
      }
    },
  };
}

module.exports = { createAiProvider };
