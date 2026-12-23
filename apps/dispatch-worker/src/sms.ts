/** Text messages to the person at the other end of a package (they may not have the app). */
export type SmsSender = (to: string, body: string) => Promise<void>;

/** Sends through a Twilio Messaging Service. Returns null (texts are off) until the four settings below are filled in. */
export function twilioSmsFromEnv(env = process.env, fetchFn: typeof fetch = fetch): SmsSender | null {
  const account = env.TWILIO_ACCOUNT_SID;
  const key = env.TWILIO_API_KEY_SID;
  const secret = env.TWILIO_API_KEY_SECRET;
  const service = env.TWILIO_MESSAGING_SERVICE_SID;
  if (!account || !key || !secret || !service) return null;
  return async (to, body) => {
    const res = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, MessagingServiceSid: service, Body: body }),
      signal: AbortSignal.timeout(10_000),
    });
    // Twilio's error text can repeat the phone number, so only its code goes in our logs.
    if (!res.ok) {
      const code = await res.json().then((j) => (j as { code?: number }).code, () => null);
      throw new Error(`twilio ${res.status} code ${code ?? 'unknown'}`);
    }
  };
}
