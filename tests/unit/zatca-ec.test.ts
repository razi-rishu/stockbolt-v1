/**
 * ZATCA keys, signatures and certificate reading in plain JavaScript
 * (api/_lib/zatca/ec.ts, 2026-12-22) give exactly what Node's crypto gave,
 * so moving to Cloudflare changes nothing for Saudi invoices.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newSecp256k1Pem, privateKeyBytes, publicKeySpki, readCertificate, signSha256 } from '../../api/_lib/zatca/ec';

const nodeKeys = Array.from({ length: 25 }, () => generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).privateKey);
const nodeSpki = (pem: string) => createPublicKey(createPrivateKey(pem)).export({ type: 'spki', format: 'der' }) as Buffer;

describe('ZATCA keys without Node crypto', () => {
  it('reads keys Node wrote (SEC1 and PKCS#8) and finds the same public key', () => {
    for (const k of nodeKeys) {
      const sec1 = k.export({ type: 'sec1', format: 'pem' }) as string;
      const pkcs8 = k.export({ type: 'pkcs8', format: 'pem' }) as string;
      expect(publicKeySpki(sec1).equals(nodeSpki(sec1))).toBe(true);
      expect(publicKeySpki(pkcs8).equals(nodeSpki(sec1))).toBe(true);
      expect(Buffer.from(privateKeyBytes(sec1)).equals(Buffer.from(privateKeyBytes(pkcs8)))).toBe(true);
    }
  });
  it('writes new keys exactly as Node exports them', () => {
    for (let i = 0; i < 25; i++) {
      const ours = newSecp256k1Pem();
      expect(createPrivateKey(ours).export({ type: 'sec1', format: 'pem' })).toBe(ours);
      expect(createPrivateKey(ours).asymmetricKeyDetails?.namedCurve).toBe('secp256k1');
    }
  });
  it('signs so that Node verifies, with the stored test key and new keys', () => {
    const keys = [readFileSync('tests/fixtures/zatca/test-key.pem', 'utf8'), ...nodeKeys.slice(0, 10).map((k) => k.export({ type: 'sec1', format: 'pem' }) as string)];
    for (const pem of keys) {
      for (const data of [Buffer.from('x'), Buffer.alloc(32, 7), Buffer.from('n1xKwd1h4bXhNlkwgIn5tDYrqmgtXfFv8rlgvn5Gjk8=', 'base64')]) {
        expect(verify('sha256', data, createPublicKey(createPrivateKey(pem)), signSha256(data, pem))).toBe(true);
      }
    }
  });
});

describe('reading certificates without Node crypto', () => {
  for (const f of ['test-cert.pem', 'test-cert-ca-issued.pem']) {
    it(`agrees with Node on ${f}`, () => {
      const der = Buffer.from(readFileSync(`tests/fixtures/zatca/${f}`, 'utf8').replace(/-----[^-]+-----|\s+/g, ''), 'base64');
      const node = new X509Certificate(der);
      const ours = readCertificate(der);
      expect(ours.issuer).toBe(node.issuer);
      expect(ours.serial_hex).toBe(node.serialNumber.toUpperCase());
      expect(ours.public_key_spki.equals(node.publicKey.export({ type: 'spki', format: 'der' }) as Buffer)).toBe(true);
      expect(ours.valid_to.toISOString()).toBe(new Date(node.validTo).toISOString());
    });
  }
});
