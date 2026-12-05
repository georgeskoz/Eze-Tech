/**
 * Expo push sender. Expo forwards to FCM (Android) and APNs (iOS); the apps' FCM/APNs credentials live in the
 * Expo (EAS) project, not here. EXPO_ACCESS_TOKEN is optional (only if "enhanced push security" is turned on).
 */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: string | null;
  /** Android notification channel created by the app (e.g. 'ring' for job offers). */
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
  /** iOS 15+: 'time-sensitive' breaks through Focus modes (needs the time-sensitive entitlement). */
  interruptionLevel?: 'active' | 'critical' | 'passive' | 'time-sensitive';
  /** Seconds the push may wait for an offline phone; a 30-second ring is useless later. */
  ttl?: number;
  categoryId?: string;
}

export interface PushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export type PushSender = (messages: PushMessage[]) => Promise<PushTicket[]>;

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export function expoPushSender(accessToken?: string, fetchImpl: typeof fetch = fetch): PushSender {
  return async (messages) => {
    if (messages.length === 0) return [];
    const tickets: PushTicket[] = [];
    // Expo accepts up to 100 messages per request.
    for (let i = 0; i < messages.length; i += 100) {
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(messages.slice(i, i + 100)),
      });
      if (!res.ok) throw new Error(`Expo push failed: HTTP ${res.status}`);
      const json = (await res.json()) as { data?: PushTicket[] };
      tickets.push(...(json.data ?? []));
    }
    return tickets;
  };
}
