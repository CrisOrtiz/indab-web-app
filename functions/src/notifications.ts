import { logger } from 'firebase-functions';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { REGION } from './options.js';
import { bellPush } from './push/bell.js';
import { adminPushDeps, sendPush } from './push/send.js';

/**
 * A new entry in someone's bell that the app wrote (a mentor's note, a new evaluation or form,
 * results, a student's activity) goes out as push too, unless they unchecked that kind or turned
 * push off in their profile (Cris, 2026-12-15). Firestore events start it, so it costs nothing
 * while nothing happens.
 */
export const bellPushSend = onDocumentCreated(
  {
    document: 'users/{uid}/notifications/{id}',
    region: REGION,
    memory: '256MiB',
    timeoutSeconds: 30,
    maxInstances: 3,
    retry: false,
  },
  async (event) => {
    const push = bellPush(event.params.id, event.data?.data() ?? {});
    if (!push) return;
    const sent = await sendPush(adminPushDeps(), event.params.uid, push.topic, push.message);
    if (sent) logger.info('bell push', { type: push.topic, sent });
  },
);
