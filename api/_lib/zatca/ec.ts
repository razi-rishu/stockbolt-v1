/**
 * ZATCA's secp256k1 keys, signatures and certificate reading, in plain
 * JavaScript (2026-12-22).
 *
 * Node's crypto did this before, but Cloudflare's runtime cannot create,
 * read or sign with secp256k1 keys. @noble/curves does the curve maths on
 * any runtime; the formats (SEC1 / PKCS#8 PEM, SPKI, DER signatures, the
 * certificate fields) are written and read here, and
 * tests/unit/zatca-ec.test.ts proves every output equals Node's.
 */
import { createHash } from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1';

const OID_EC_PUBLIC_KEY = '1.2.840.10045.2.1';
const OID_SECP256K1 = '1.3.132.0.10';

// ── DER writing ─────────────────────────────────────────────────────────
function len(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, value: Buffer): Buffer => Buffer.concat([Buffer.from([tag]), len(value.length), value]);
const seq = (...parts: Buffer[]): Buffer => tlv(0x30, Buffer.concat(parts));
function oid(dotted: string): Buffer {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [40 * a! + b!];
  for (const n of rest) {
    const chunk: number[] = [];
    let v = n;
    do { chunk.unshift(v & 0x7f); v = Math.floor(v / 128); } while (v > 0);
    for (let i = 0; i < chunk.length - 1; i++) chunk[i]! |= 0x80;
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

// ── DER reading ─────────────────────────────────────────────────────────
/** pos = where the element's tag is; start/end = its content. */
interface Der { pos: number; tag: number; start: number; end: number; next: number }
function at(buf: Buffer, pos: number): Der {
  const tag = buf[pos]!;
  let n = buf[pos + 1]!;
  let start = pos + 2;
  if (n & 0x80) {
    const k = n & 0x7f;
    n = 0;
    for (let i = 0; i < k; i++) n = n * 256 + buf[pos + 2 + i]!;
    start += k;
  }
  if (start + n > buf.length) throw new Error('Damaged key or certificate');
  return { pos, tag, start, end: start + n, next: start + n };
}
/** The elements inside a SEQUENCE / SET / context tag. */
function children(buf: Buffer, el: Der): Der[] {
  const out: Der[] = [];
  for (let p = el.start; p < el.end; p = out[out.length - 1]!.next) out.push(at(buf, p));
  return out;
}
function oidText(buf: Buffer, el: Der): string {
  const b = buf.subarray(el.start, el.end);
  const parts = [Math.floor(b[0]! / 40), b[0]! % 40];
  let v = 0;
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i]! & 0x7f);
    if (!(b[i]! & 0x80)) { parts.push(v); v = 0; }
  }
  return parts.join('.');
}

const pemBody = (pem: string): Buffer =>
  Buffer.from(pem.replace(/-----(BEGIN|END)[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
function pem(label: string, der: Buffer): string {
  const b64 = der.toString('base64').match(/.{1,64}/g)!.join('\n');
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

// ── Keys ────────────────────────────────────────────────────────────────
/** The 32-byte secret from a SEC1 ("EC PRIVATE KEY") or PKCS#8 ("PRIVATE KEY") PEM. */
export function privateKeyBytes(private_key_pem: string): Uint8Array {
  let der = pemBody(private_key_pem);
  let top = children(der, at(der, 0));
  // PKCS#8: version, algorithm, OCTET STRING holding the SEC1 key.
  if (top[1]?.tag === 0x30) {
    const algo = children(der, top[1]);
    if (oidText(der, algo[1]!) !== OID_SECP256K1) throw new Error('This key is not a secp256k1 key');
    der = der.subarray(top[2]!.start, top[2]!.end);
    top = children(der, at(der, 0));
  }
  const secret = top[1];
  if (!secret || secret.tag !== 0x04) throw new Error('Damaged private key');
  const d = der.subarray(secret.start, secret.end);
  // Left-pad: a secret starting with zero bytes may be stored shorter.
  const out = new Uint8Array(32);
  out.set(d, 32 - d.length);
  return out;
}

/** A new key as SEC1 PEM ("EC PRIVATE KEY"), the layout Node's export wrote. */
export function newSecp256k1Pem(): string {
  const d = secp256k1.utils.randomPrivateKey();
  const pub = Buffer.from(secp256k1.getPublicKey(d, false));
  return pem('EC PRIVATE KEY', seq(
    tlv(0x02, Buffer.from([1])),
    tlv(0x04, Buffer.from(d)),
    tlv(0xa0, oid(OID_SECP256K1)),
    tlv(0xa1, tlv(0x03, Buffer.concat([Buffer.from([0]), pub]))),
  ));
}

/** The public key as SubjectPublicKeyInfo DER (what a CSR and certificate carry). */
export function publicKeySpki(private_key_pem: string): Buffer {
  const pub = Buffer.from(secp256k1.getPublicKey(privateKeyBytes(private_key_pem), false));
  return seq(seq(oid(OID_EC_PUBLIC_KEY), oid(OID_SECP256K1)), tlv(0x03, Buffer.concat([Buffer.from([0]), pub])));
}

/** ECDSA with SHA-256 over `data`; DER signature, like Node's createSign('sha256'). */
export function signSha256(data: Uint8Array, private_key_pem: string): Buffer {
  const hash = createHash('sha256').update(data).digest();
  return Buffer.from(secp256k1.sign(hash, privateKeyBytes(private_key_pem)).toDERRawBytes());
}

// ── Certificates ────────────────────────────────────────────────────────
// Short names as OpenSSL (and so Node's X509Certificate) prints them.
const NAMES: Record<string, string> = {
  '2.5.4.3': 'CN', '2.5.4.4': 'SN', '2.5.4.5': 'serialNumber', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST',
  '2.5.4.9': 'street', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.12': 'title', '2.5.4.42': 'GN',
  '0.9.2342.19200300.100.1.25': 'DC', '0.9.2342.19200300.100.1.1': 'UID', '1.2.840.113549.1.9.1': 'emailAddress',
};

export interface CertificateFields {
  /** As Node's x509.issuer: "C=SA\nO=…\nCN=…", in certificate order. */
  issuer: string;
  /** Upper-case hex, as Node's x509.serialNumber. */
  serial_hex: string;
  public_key_spki: Buffer;
  valid_to: Date;
}

function readTime(buf: Buffer, el: Der): Date {
  const s = buf.subarray(el.start, el.end).toString('latin1');
  // UTCTime YYMMDDHHMMSSZ (50–99 = 19xx), or GeneralizedTime YYYYMMDDHHMMSSZ.
  const full = el.tag === 0x17 ? `${Number(s.slice(0, 2)) >= 50 ? '19' : '20'}${s}` : s;
  const [y, mo, d, h, mi, se] = [0, 4, 6, 8, 10, 12].map((i, k) => Number(full.slice(i, k === 0 ? 4 : i + 2)));
  return new Date(Date.UTC(y!, mo! - 1, d!, h!, mi!, se!));
}

export function readCertificate(der: Buffer): CertificateFields {
  const cert = at(der, 0);
  const tbsEl = children(der, cert)[0]!;
  const tbs = children(der, tbsEl);
  let i = tbs[0]!.tag === 0xa0 ? 1 : 0;   // optional explicit version
  const serial = tbs[i++]!;
  i++;                                     // signature algorithm
  const issuerEl = tbs[i++]!;
  const validity = children(der, tbs[i++]!);
  i++;                                     // subject
  const spki = tbs[i]!;
  const issuer = children(der, issuerEl).flatMap((rdn) => children(der, rdn).map((atv) => {
    const [type, value] = children(der, atv);
    const o = oidText(der, type!);
    return `${NAMES[o] ?? o}=${der.subarray(value!.start, value!.end).toString('utf8')}`;
  })).join('\n');
  let serialBytes = der.subarray(serial.start, serial.end);
  while (serialBytes.length > 1 && serialBytes[0] === 0) serialBytes = serialBytes.subarray(1);
  return {
    issuer,
    serial_hex: serialBytes.toString('hex').toUpperCase(),
    public_key_spki: Buffer.from(der.subarray(spki.pos, spki.end)),
    valid_to: readTime(der, validity[1]!),
  };
}

