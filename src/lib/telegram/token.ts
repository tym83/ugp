import { createHmac, timingSafeEqual } from "node:crypto";

export type Target = { kind: "a" | "c"; id: string };
const signature = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(`telegram-subscribe-v1:${payload}`).digest("base64url").slice(0, 22);

export function signToken(target: Target, secret: string): string {
  if (!secret || !/^[a-zA-Z0-9-]{1,39}$/.test(target.id)) throw new Error("Invalid subscription target");
  const payload = target.kind + target.id;
  return `${payload}_${signature(payload, secret)}`;
}

export function verifyToken(token: string, secret: string): Target | null {
  if (!secret || !/^[ac][a-zA-Z0-9-]{1,39}_[A-Za-z0-9_-]{22}$/.test(token)) return null;
  const payload = token.slice(0, -23);
  if (!timingSafeEqual(Buffer.from(token.slice(-22)), Buffer.from(signature(payload, secret)))) return null;
  return { kind: payload[0] as Target["kind"], id: payload.slice(1) };
}

export function subscriptionLink(target: Target): string | null {
  const { TELEGRAM_BOT_TOKEN: secret, TELEGRAM_BOT_USERNAME: username } = process.env;
  if (!secret || !username || !/^[A-Za-z0-9_]+$/.test(username)) return null;
  return `https://t.me/${username}?start=${signToken(target, secret)}`;
}

export function validWebhookSecret(received: string | null, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
