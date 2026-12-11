/**
 * ZATCA phase 2, part Z3 — the signing key and the certificate request (CSR).
 *
 * Plain Node crypto plus a small DER writer, so it runs on Vercel without the
 * openssl program. The CSR has the shape ZATCA asks for (and that openssl
 * makes from ZATCA's template; tests compare the two byte for byte):
 *   subject  CN = device name, OU = branch, O = taxpayer name, C = SA
 *   ext      1.3.6.1.4.1.311.20.2 = certificate template name
 *            (TSTZATCA-Code-Signing sandbox, PREZATCA-Code-Signing simulation,
 *             ZATCA-Code-Signing production)
 *            subjectAltName dirName: SN = 1-solution|2-model|3-serial,
 *            UID = VAT number, title = invoice types (1100 = standard + simplified),
 *            registeredAddress, businessCategory
 * Key: ECDSA secp256k1. Signature: ecdsa-with-SHA256.
 */
import { createPrivateKey, createPublicKey, createSign, generateKeyPairSync } from 'node:crypto';

export type ZatcaEnvironment = 'sandbox' | 'simulation' | 'production';

export const ZATCA_TEMPLATE_NAME: Record<ZatcaEnvironment, string> = {
  sandbox: 'TSTZATCA-Code-Signing',
  simulation: 'PREZATCA-Code-Signing',
  production: 'ZATCA-Code-Signing',
};

export interface ZatcaCsrInfo {
  environment: ZatcaEnvironment;
  common_name: string;          // device / solution name, e.g. "StockBolt-<company>"
  branch_name: string;          // OU
  taxpayer_name: string;        // O
  vat_number: string;           // UID, 15 digits
  solution_name: string;        // SN part 1
  model: string;                // SN part 2
  serial: string;               // SN part 3 (device uuid)
  invoice_types: string;        // title, e.g. "1100"
  location: string;             // registeredAddress
  industry: string;             // businessCategory
}

// ── DER writer ───────────────────────────────────────────────────────────────
function len(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function tlv(tag: number, content: Buffer): Buffer { return Buffer.concat([Buffer.from([tag]), len(content.length), content]); }
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, 'utf8'));
const printable = (s: string) => tlv(0x13, Buffer.from(s, 'ascii'));
const octet = (b: Buffer) => tlv(0x04, b);
const bitString = (b: Buffer) => tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
function oid(dotted: string): Buffer {
  const p = dotted.split('.').map(Number);
  const out: number[] = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) {
    const b: number[] = [n & 0x7f];
    for (let v = n >>> 7; v > 0; v >>>= 7) b.unshift(0x80 | (v & 0x7f));
    out.push(...b);
  }
  return tlv(0x06, Buffer.from(out));
}
const attr = (o: string, value: Buffer) => set(seq(oid(o), value));

const OID = {
  cn: '2.5.4.3', ou: '2.5.4.11', o: '2.5.4.10', c: '2.5.4.6',
  surname: '2.5.4.4', uid: '0.9.2342.19200300.100.1.1', title: '2.5.4.12',
  registeredAddress: '2.5.4.26', businessCategory: '2.5.4.15',
  extensionRequest: '1.2.840.113549.1.9.14', templateName: '1.3.6.1.4.1.311.20.2',
  subjectAltName: '2.5.29.17', ecdsaSha256: '1.2.840.10045.4.3.2',
};

/** The CertificationRequestInfo (the part that is signed). */
export function csrInfoDer(info: ZatcaCsrInfo, public_key_spki_der: Buffer): Buffer {
  const subject = seq(
    attr(OID.cn, utf8(info.common_name)),
    attr(OID.ou, utf8(info.branch_name)),
    attr(OID.o, utf8(info.taxpayer_name)),
    attr(OID.c, printable('SA')),
  );
  const dirName = seq(
    attr(OID.surname, utf8(`1-${info.solution_name}|2-${info.model}|3-${info.serial}`)),
    attr(OID.uid, utf8(info.vat_number)),
    attr(OID.title, utf8(info.invoice_types)),
    attr(OID.registeredAddress, utf8(info.location)),
    attr(OID.businessCategory, utf8(info.industry)),
  );
  const san = seq(tlv(0xa4, dirName));
  const extensions = seq(
    seq(oid(OID.templateName), octet(utf8(ZATCA_TEMPLATE_NAME[info.environment]))),
    seq(oid(OID.subjectAltName), octet(san)),
  );
  const attributes = tlv(0xa0, seq(oid(OID.extensionRequest), set(extensions)));
  return seq(tlv(0x02, Buffer.from([0])), subject, public_key_spki_der, attributes);
}

function pem(label: string, der: Buffer): string {
  const b64 = der.toString('base64').match(/.{1,64}/g)!.join('\n');
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

/** A signed CSR (PEM) for the given private key. */
export function buildZatcaCsr(info: ZatcaCsrInfo, private_key_pem: string): string {
  const priv = createPrivateKey(private_key_pem);
  const spki = createPublicKey(priv).export({ type: 'spki', format: 'der' }) as Buffer;
  const reqInfo = csrInfoDer(info, spki);
  const signature = createSign('sha256').update(reqInfo).sign(priv);
  return pem('CERTIFICATE REQUEST', seq(reqInfo, seq(oid(OID.ecdsaSha256)), bitString(signature)));
}

/** A new secp256k1 signing key, PEM (SEC1 "EC PRIVATE KEY"). */
export function newZatcaKey(): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return privateKey.export({ type: 'sec1', format: 'pem' }) as string;
}
