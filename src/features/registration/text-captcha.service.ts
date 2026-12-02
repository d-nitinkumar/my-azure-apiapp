import { randomInt, randomUUID } from "node:crypto";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
const VERIFICATION_LIFETIME_MS = 10 * 60 * 1000;
const MAX_ACTIVE_RECORDS = 5_000;

type StoredChallenge = {
  answer: string;
  expiresAt: number;
  requesterIp: string;
};

type StoredVerification = {
  expiresAt: number;
  requesterIp: string;
};

export class TextCaptchaService {
  private readonly challenges = new Map<string, StoredChallenge>();
  private readonly verifications = new Map<string, StoredVerification>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly randomIndex: (exclusiveMax: number) => number = randomInt,
  ) {}

  createChallenge(requesterIp: string) {
    this.removeExpiredRecords();
    this.enforceCapacity(this.challenges);

    const answer = Array.from(
      { length: CODE_LENGTH },
      () => CODE_ALPHABET[this.randomIndex(CODE_ALPHABET.length)] ?? CODE_ALPHABET[0],
    ).join("");
    const challengeId = randomUUID();
    this.challenges.set(challengeId, {
      answer,
      expiresAt: this.now() + CHALLENGE_LIFETIME_MS,
      requesterIp,
    });

    return {
      challengeId,
      imageDataUrl: `data:image/svg+xml;base64,${Buffer.from(this.createSvg(answer)).toString("base64")}`,
      altText: "A distorted six-character verification code",
    };
  }

  verifyChallenge(challengeId: string, answer: string, requesterIp: string): string | null {
    const challenge = this.challenges.get(challengeId);
    if (!challenge) return null;

    // A challenge can only be attempted once, including an incorrect attempt.
    this.challenges.delete(challengeId);
    if (
      challenge.expiresAt <= this.now() ||
      challenge.requesterIp !== requesterIp ||
      answer.trim().toUpperCase() !== challenge.answer
    ) {
      return null;
    }

    this.removeExpiredRecords();
    this.enforceCapacity(this.verifications);
    const verificationToken = randomUUID();
    this.verifications.set(verificationToken, {
      expiresAt: this.now() + VERIFICATION_LIFETIME_MS,
      requesterIp,
    });
    return verificationToken;
  }

  consumeVerificationToken(token: string, requesterIp: string): boolean {
    const verification = this.verifications.get(token);
    if (!verification) return false;
    this.verifications.delete(token);
    return verification.expiresAt > this.now() && verification.requesterIp === requesterIp;
  }

  private createSvg(answer: string): string {
    const noise = Array.from({ length: 7 }, () => {
      const x1 = this.randomIndex(300);
      const y1 = this.randomIndex(100);
      const x2 = this.randomIndex(300);
      const y2 = this.randomIndex(100);
      return `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="#75808b" stroke-width="1.5" opacity=".58"/>`;
    }).join("");

    const characters = [...answer]
      .map((character, index) => {
        const x = 30 + index * 43;
        const y = 64 + this.randomIndex(17) - 8;
        const angle = this.randomIndex(29) - 14;
        return `<text x="${x}" y="${y}" transform="rotate(${angle} ${x} ${y})" fill="#8d3038" font-family="Georgia,serif" font-size="43" font-weight="600">${character}</text>`;
      })
      .join("");

    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="110" viewBox="0 0 320 110"><rect width="320" height="110" rx="8" fill="#f7f7f7"/>${noise}${characters}</svg>`;
  }

  private removeExpiredRecords(): void {
    const now = this.now();
    for (const [id, challenge] of this.challenges) {
      if (challenge.expiresAt <= now) this.challenges.delete(id);
    }
    for (const [token, verification] of this.verifications) {
      if (verification.expiresAt <= now) this.verifications.delete(token);
    }
  }

  private enforceCapacity<T>(records: Map<string, T>): void {
    if (records.size < MAX_ACTIVE_RECORDS) return;
    const oldestId = records.keys().next().value;
    if (oldestId) records.delete(oldestId);
  }
}
