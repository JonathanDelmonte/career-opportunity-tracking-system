import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encryptPayload, generateVapidKeys, MAX_BODY, MAX_PLAINTEXT, validPushKeys, vapidToken } from "@/modules/notifications/push/crypto";

const b = (s: string) => Buffer.from(s, "base64url");

/** Exemplo publicado na RFC 8291, seção 5. */
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  senderPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

/** O que o navegador faz ao receber: escrito à parte, a partir da norma. */
function browserDecrypt(body: Buffer, receiver: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const sender = body.subarray(21, 21 + body[20]!);
  const sealed = body.subarray(21 + body[20]!);
  const ikm = Buffer.from(hkdfSync("sha256", receiver.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), receiver.getPublicKey(), sender]), 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12));
  const d = createDecipheriv("aes-128-gcm", key, nonce);
  d.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  expect(text.at(-1)).toBe(2);
  return text.subarray(0, -1).toString("utf8");
}

describe("Web Push", () => {
  it("gera byte a byte o exemplo da RFC 8291", () => {
    const body = encryptPayload(Buffer.from(RFC.plaintext), { p256dh: RFC.p256dh, auth: RFC.auth }, { salt: b(RFC.salt), privateKey: b(RFC.senderPrivate) });
    expect(body.toString("base64url")).toBe(RFC.body);
  });

  it("o navegador lê o que foi criptografado, e cada envio sai diferente", () => {
    const receiver = createECDH("prime256v1");
    receiver.generateKeys();
    const auth = randomBytes(16);
    const keys = { p256dh: receiver.getPublicKey("base64url"), auth: auth.toString("base64url") };
    const text = JSON.stringify({ title: "Entrevista amanhã às 14:00", body: "Ação, coração e 🎉" });
    const [one, two] = [encryptPayload(Buffer.from(text), keys), encryptPayload(Buffer.from(text), keys)];
    expect(browserDecrypt(one, receiver, auth)).toBe(text);
    expect(one.equals(two)).toBe(false);
  });

  it("respeita o tamanho máximo que todo serviço aceita", () => {
    const keys = { p256dh: RFC.p256dh, auth: RFC.auth };
    expect(encryptPayload(Buffer.alloc(MAX_PLAINTEXT, 97), keys).length).toBeLessThanOrEqual(MAX_BODY);
    expect(() => encryptPayload(Buffer.alloc(MAX_PLAINTEXT + 1, 97), keys)).toThrow(RangeError);
  });

  it("recusa chaves de aparelho malformadas ou fora da curva", () => {
    expect(validPushKeys({ p256dh: RFC.p256dh, auth: RFC.auth })).toBe(true);
    expect(validPushKeys({ p256dh: RFC.p256dh, auth: "AAAA" })).toBe(false);
    expect(validPushKeys({ p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url"), auth: RFC.auth })).toBe(false);
    expect(validPushKeys({ p256dh: RFC.p256dh.slice(0, 40), auth: RFC.auth })).toBe(false);
  });

  it("assina a identificação de um jeito que o serviço de entrega confere com a chave pública", () => {
    const keys = generateVapidKeys();
    expect(b(keys.publicKey)).toHaveLength(65);
    expect(b(keys.privateKey)).toHaveLength(32);
    const expiresAt = new Date("2026-12-24T00:00:00Z");
    const token = vapidToken(keys, { audience: "https://fcm.googleapis.com", subject: "https://farol.example.com", expiresAt });
    const [head, payload, signature] = token.split(".") as [string, string, string];
    expect(JSON.parse(b(head).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(b(payload).toString())).toEqual({ aud: "https://fcm.googleapis.com", sub: "https://farol.example.com", exp: expiresAt.getTime() / 1000 });
    const point = b(keys.publicKey);
    const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
    expect(verify("sha256", Buffer.from(`${head}.${payload}`), { key, dsaEncoding: "ieee-p1363" }, b(signature))).toBe(true);
  });
});
