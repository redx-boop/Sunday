import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Argon2id with OWASP-recommended minimum parameters (19 MiB, 2 passes, 1 lane).
 * These are deliberately verified server-side only.
 */
const ARGON_OPTIONS: argon2.HashOptions = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

@Injectable()
export class PinService {
  private dummyHashPromise: Promise<string> | null = null;

  hash(pin: string): Promise<string> {
    return argon2.hash(pin, ARGON_OPTIONS);
  }

  async verify(hash: string, pin: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, pin);
    } catch {
      return false;
    }
  }

  /**
   * Runs a real Argon2 verification for unknown usernames so response time
   * does not reveal whether an account exists.
   */
  async verifyDummy(pin: string): Promise<void> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = argon2.hash('not-a-real-pin-placeholder', ARGON_OPTIONS);
    }
    const dummyHash = await this.dummyHashPromise;
    if (dummyHash) await this.verify(dummyHash, pin);
  }
}
