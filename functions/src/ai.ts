import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  FakeProvider,
  GEMINI_MODELS,
  GeminiProvider,
  GROQ_MODELS,
  GroqProvider,
  type AiProvider,
} from './ai/providers.js';
import { ChartAiService } from './ai/service.js';
import { AdminAiStore } from './ai/store.js';
import { SECURE_CALLABLE } from './options.js';

/**
 * Free keys in Secret Manager: Gemini from Google AI Studio (in a Google Cloud project WITHOUT
 * billing, so it can never charge) and Groq from console.groq.com. Both must exist before deploy.
 */
const GEMINI_KEY = defineSecret('GEMINI_API_KEY');
const GROQ_KEY = defineSecret('GROQ_API_KEY');

const fake = () => process.env.FUNCTIONS_EMULATOR === 'true' && process.env.AI_FAKE === '1';

let service: ChartAiService | undefined;
function chartAi(): ChartAiService {
  service ??= new ChartAiService(new AdminAiStore(), (): AiProvider[] =>
    fake()
      ? [new FakeProvider()]
      : [
          ...GEMINI_MODELS.map((m) => new GeminiProvider(m, () => GEMINI_KEY.value())),
          ...GROQ_MODELS.map((m) => new GroqProvider(m, () => GROQ_KEY.value())),
        ],
  );
  return service;
}

/**
 * "Preguntar a la IA" on the Operar chart: explains a range of bars the user picked, with the
 * indicators and INDAB's own news calendar. Daily limit per user (aiUsage/{uid}).
 */
export const chartAsk = onCall(
  {
    ...SECURE_CALLABLE,
    secrets: [GEMINI_KEY, GROQ_KEY],
    timeoutSeconds: 90,
    maxInstances: 2,
  },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    return chartAi().ask(
      request.auth.uid,
      request.auth.token.email_verified === true,
      request.data,
    );
  },
);

/**
 * "Mi estrategia": reads a source the user (or an admin, for INDAB's) just added and writes its
 * summary and the rules "¿Cumple mi plan?" checks. Counts as one question of the daily limit.
 */
export const strategyDigest = onCall(
  {
    ...SECURE_CALLABLE,
    secrets: [GEMINI_KEY, GROQ_KEY],
    timeoutSeconds: 90,
    maxInstances: 2,
  },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    return chartAi().digest(
      request.auth.uid,
      request.auth.token.email_verified === true,
      request.data,
    );
  },
);
