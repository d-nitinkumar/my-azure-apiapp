import { createHash, createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export type EncryptedValue = {
  ciphertext: Buffer;
  nonce: Buffer;
  authTag: Buffer;
};

function encryptionKey(secret: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("jkcf-entra-v1"), Buffer.from("token-bundle"), 32),
  );
}

export function hashSessionId(sessionId: string): string {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}

export function hashState(state: string): string {
  return createHash("sha256").update(state, "utf8").digest("hex");
}

export function createApplicantResponseToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashApplicantResponseToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function createSessionId(): string {
  return randomBytes(32).toString("base64url");
}

export function encryptTokenBundle(value: unknown, secret: string): EncryptedValue {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), nonce);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return { ciphertext, nonce, authTag: cipher.getAuthTag() };
}

export function decryptTokenBundle<T>(
  encrypted: EncryptedValue,
  secret: string,
): T {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(secret),
    encrypted.nonce,
  );
  decipher.setAuthTag(encrypted.authTag);
  const plaintext = Buffer.concat([
    decipher.update(encrypted.ciphertext),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as T;
}
