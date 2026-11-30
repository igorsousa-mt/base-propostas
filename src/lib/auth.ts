// Senha única de acesso ao site (SITE_PASSWORD) + token do robô (INGEST_TOKEN).
export const COOKIE = "propostas_sess";

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function sessionValue() {
  return sha256(`${process.env.SITE_PASSWORD || ""}::${process.env.SESSION_SECRET || process.env.INGEST_TOKEN || ""}`);
}

export async function hmacHex(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function isRobot(req: Request) {
  const t = process.env.INGEST_TOKEN;
  return !!t && req.headers.get("authorization") === `Bearer ${t}`;
}
