/**
 * ZATCA phase 2, part Z2 — signing (server only: the private key never reaches a browser).
 *
 * Takes the unsigned XML from src/lib/einvoice/zatca.ts and returns it signed:
 * the XAdES block in ext:UBLExtensions and the phase 2 QR code (tags 1–9).
 * The invoice hash does not change on signing (ZATCA leaves both out).
 *
 * The procedure and the template text are copied byte for byte from the
 * open-source zatca-xml-js (MIT), whose example runs against ZATCA's
 * sandbox. ZATCA's quirks it keeps:
 *   • the signature is ECDSA (secp256k1, SHA-256) over the 32 raw bytes of the
 *     invoice hash, not over SignedInfo;
 *   • the certificate and SignedProperties digests are base64 of the HEX
 *     SHA-256 text, and SignedProperties is hashed in the "for signing" form
 *     (ds namespace on each ds element, self-closed DigestMethod);
 *   • the document carries SignedProperties with that form's indentation;
 *   • QR tag 7 holds the base64 signature TEXT, tag 8 the public key (DER),
 *     tag 9 the certificate's own signature bytes.
 * Checked against ZATCA's developer sandbox on 2026-12-11 (made-up company):
 * standard invoice / credit / debit note CLEARED, simplified ones REPORTED,
 * no errors or warnings; a changed signature or amount is refused. Two fixes
 * came from it: QR tag 3 has no "Z", and tag 4 is the amount due.
 */
import { createHash } from 'node:crypto';
// Plain-JavaScript secp256k1 and certificate reading (ec.ts): Cloudflare's runtime cannot do them with Node crypto.
import { readCertificate, signSha256 } from './ec.js';
import { zatcaInvoiceHash } from '../../../src/lib/einvoice/zatca.js';

/** SignedProperties as hashed. Exact text; do not reformat. */
const SIGNED_PROPERTIES_FOR_SIGNING = "<xades:SignedProperties xmlns:xades=\"http://uri.etsi.org/01903/v1.3.2#\" Id=\"xadesSignedProperties\">\n                                    <xades:SignedSignatureProperties>\n                                        <xades:SigningTime>SET_SIGN_TIMESTAMP</xades:SigningTime>\n                                        <xades:SigningCertificate>\n                                            <xades:Cert>\n                                                <xades:CertDigest>\n                                                    <ds:DigestMethod xmlns:ds=\"http://www.w3.org/2000/09/xmldsig#\" Algorithm=\"http://www.w3.org/2001/04/xmlenc#sha256\"/>\n                                                    <ds:DigestValue xmlns:ds=\"http://www.w3.org/2000/09/xmldsig#\">SET_CERTIFICATE_HASH</ds:DigestValue>\n                                                </xades:CertDigest>\n                                                <xades:IssuerSerial>\n                                                    <ds:X509IssuerName xmlns:ds=\"http://www.w3.org/2000/09/xmldsig#\">SET_CERTIFICATE_ISSUER</ds:X509IssuerName>\n                                                    <ds:X509SerialNumber xmlns:ds=\"http://www.w3.org/2000/09/xmldsig#\">SET_CERTIFICATE_SERIAL_NUMBER</ds:X509SerialNumber>\n                                                </xades:IssuerSerial>\n                                            </xades:Cert>\n                                        </xades:SigningCertificate>\n                                    </xades:SignedSignatureProperties>\n                                </xades:SignedProperties>";
/** SignedProperties as written into the document. Exact text; do not reformat. */
const SIGNED_PROPERTIES_IN_DOCUMENT = "<xades:SignedProperties xmlns:xades=\"http://uri.etsi.org/01903/v1.3.2#\" Id=\"xadesSignedProperties\">\n                                    <xades:SignedSignatureProperties>\n                                        <xades:SigningTime>SET_SIGN_TIMESTAMP</xades:SigningTime>\n                                        <xades:SigningCertificate>\n                                            <xades:Cert>\n                                                <xades:CertDigest>\n                                                    <ds:DigestMethod Algorithm=\"http://www.w3.org/2001/04/xmlenc#sha256\"></ds:DigestMethod>\n                                                    <ds:DigestValue>SET_CERTIFICATE_HASH</ds:DigestValue>\n                                                </xades:CertDigest>\n                                                <xades:IssuerSerial>\n                                                    <ds:X509IssuerName>SET_CERTIFICATE_ISSUER</ds:X509IssuerName>\n                                                    <ds:X509SerialNumber>SET_CERTIFICATE_SERIAL_NUMBER</ds:X509SerialNumber>\n                                                </xades:IssuerSerial>\n                                            </xades:Cert>\n                                        </xades:SigningCertificate>\n                                    </xades:SignedSignatureProperties>\n                                </xades:SignedProperties>";
/** The ext:UBLExtension block. Exact text; do not reformat. */
const UBL_EXTENSION = "\n    <ext:UBLExtension>\n        <ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>\n        <ext:ExtensionContent>\n            <sig:UBLDocumentSignatures\n                    xmlns:sac=\"urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2\"\n                    xmlns:sbc=\"urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2\"\n                    xmlns:sig=\"urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2\">\n                <sac:SignatureInformation>\n                    <cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>\n                    <sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>\n                    <ds:Signature Id=\"signature\" xmlns:ds=\"http://www.w3.org/2000/09/xmldsig#\">\n                        <ds:SignedInfo>\n                            <ds:CanonicalizationMethod\n                                    Algorithm=\"http://www.w3.org/2006/12/xml-c14n11\"/>\n                            <ds:SignatureMethod\n                                    Algorithm=\"http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256\"/>\n                            <ds:Reference Id=\"invoiceSignedData\" URI=\"\">\n                                <ds:Transforms>\n                                    <ds:Transform\n                                            Algorithm=\"http://www.w3.org/TR/1999/REC-xpath-19991116\">\n                                        <ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath>\n                                    </ds:Transform>\n                                    <ds:Transform\n                                            Algorithm=\"http://www.w3.org/TR/1999/REC-xpath-19991116\">\n                                        <ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath>\n                                    </ds:Transform>\n                                    <ds:Transform\n                                            Algorithm=\"http://www.w3.org/TR/1999/REC-xpath-19991116\">\n                                        <ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath>\n                                    </ds:Transform>\n                                    <ds:Transform\n                                            Algorithm=\"http://www.w3.org/2006/12/xml-c14n11\"/>\n                                </ds:Transforms>\n                                <ds:DigestMethod\n                                        Algorithm=\"http://www.w3.org/2001/04/xmlenc#sha256\"/>\n                                <ds:DigestValue>SET_INVOICE_HASH</ds:DigestValue>\n                            </ds:Reference>\n                            <ds:Reference\n                                    Type=\"http://www.w3.org/2000/09/xmldsig#SignatureProperties\"\n                                    URI=\"#xadesSignedProperties\">\n                                <ds:DigestMethod\n                                        Algorithm=\"http://www.w3.org/2001/04/xmlenc#sha256\"/>\n                                <ds:DigestValue>SET_SIGNED_PROPERTIES_HASH</ds:DigestValue>\n                            </ds:Reference>\n                        </ds:SignedInfo>\n                        <ds:SignatureValue>SET_DIGITAL_SIGNATURE</ds:SignatureValue>\n                        <ds:KeyInfo>\n                            <ds:X509Data>\n                                <ds:X509Certificate>SET_CERTIFICATE</ds:X509Certificate>\n                            </ds:X509Data>\n                        </ds:KeyInfo>\n                        <ds:Object>\n                            <xades:QualifyingProperties Target=\"signature\"\n                                                        xmlns:xades=\"http://uri.etsi.org/01903/v1.3.2#\">\n                                SET_SIGNED_PROPERTIES_XML\n                            </xades:QualifyingProperties>\n                        </ds:Object>\n                    </ds:Signature>\n                </sac:SignatureInformation>\n            </sig:UBLDocumentSignatures>\n        </ext:ExtensionContent>\n    </ext:UBLExtension>";

export interface ZatcaSigner {
  /** PEM private key (SEC1 "EC PRIVATE KEY" or PKCS#8), secp256k1. */
  private_key_pem: string;
  /** The certificate ZATCA issued: base64 body, with or without PEM lines. */
  certificate: string;
}

export interface SignedZatcaDocument {
  xml: string;
  invoice_hash: string;
  qr: string;
  signing_time: string;
}

/** The certificate as ZATCA writes it: base64 on one line, no PEM armour. */
export function cleanCertificate(cert: string): string {
  return cert.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
}

function hexDigestBase64(text: string): string {
  return Buffer.from(createHash('sha256').update(text, 'utf8').digest('hex')).toString('base64');
}

/** Reads one DER element: [tag, header length, content length]. */
function derAt(buf: Buffer, pos: number): { tag: number; start: number; end: number } {
  const tag = buf[pos];
  let len = buf[pos + 1];
  let start = pos + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | buf[pos + 2 + i];
    start += n;
  }
  return { tag, start, end: start + len };
}

/** The certificate's signature bytes (the BIT STRING after tbsCertificate and the algorithm). */
export function certificateSignatureBytes(der: Buffer): Buffer {
  const cert = derAt(der, 0);
  const tbs = derAt(der, cert.start);
  const alg = derAt(der, tbs.end);
  const sig = derAt(der, alg.end);
  if (cert.tag !== 0x30 || tbs.tag !== 0x30 || alg.tag !== 0x30 || sig.tag !== 0x03) throw new Error('Unexpected certificate layout');
  return der.subarray(sig.start + 1, sig.end);   // skip the unused-bits byte
}

export interface CertificateInfo { hash: string; issuer: string; serial_number: string; public_key: Buffer; signature: Buffer }

export function certificateInfo(certificate: string): CertificateInfo {
  const b64 = cleanCertificate(certificate);
  const der = Buffer.from(b64, 'base64');
  const x509 = readCertificate(der);
  return {
    hash: hexDigestBase64(b64),
    issuer: x509.issuer.split('\n').reverse().join(', '),
    serial_number: BigInt(`0x${x509.serial_hex}`).toString(10),
    public_key: x509.public_key_spki,
    signature: certificateSignatureBytes(der),
  };
}

/** ECDSA over the raw invoice-hash bytes; DER, base64. */
export function signInvoiceHash(invoice_hash: string, private_key_pem: string): string {
  return signSha256(Buffer.from(invoice_hash, 'base64'), private_key_pem).toString('base64');
}

function tlv(tag: number, value: Buffer): Buffer {
  if (value.length > 255) throw new Error(`ZATCA QR tag ${tag} is longer than 255 bytes`);
  return Buffer.concat([Buffer.from([tag, value.length]), value]);
}

function pick(xml: string, re: RegExp, what: string): string {
  const m = xml.match(re);
  if (!m) throw new Error(`ZATCA QR: ${what} not found in the XML`);
  return m[1];
}

/** XML text back to the value (only the escapes the builder writes). */
function unescapeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#xD;/g, '\r').replace(/&amp;/g, '&');
}

/** Phase 2 QR (tags 1–9), read from the unsigned XML. */
export function zatcaPhase2Qr(xml: string, invoice_hash: string, signature: string, cert: CertificateInfo): string {
  const seller = xml.slice(xml.indexOf('<cac:AccountingSupplierParty>'), xml.indexOf('</cac:AccountingSupplierParty>'));
  const date = pick(xml, /<cbc:IssueDate>([^<]+)<\/cbc:IssueDate>/, 'issue date');
  const time = pick(xml, /<cbc:IssueTime>([^<]+)<\/cbc:IssueTime>/, 'issue time');
  const utf8 = (s: string) => Buffer.from(s, 'utf8');
  return Buffer.concat([
    tlv(1, utf8(unescapeXml(pick(seller, /<cbc:RegistrationName>([^<]*)<\/cbc:RegistrationName>/, 'seller name')))),
    tlv(2, utf8(pick(seller, /<cbc:CompanyID>([^<]*)<\/cbc:CompanyID>/, 'seller VAT number'))),
    tlv(3, utf8(`${date}T${time}`)),   // no "Z": ZATCA compares it with IssueDate + IssueTime (KSA-25)
    // Amount due (BT-115), i.e. after cash rounding — ZATCA warns otherwise.
    tlv(4, utf8(pick(xml, /<cbc:PayableAmount currencyID="SAR">([^<]+)</, 'amount due'))),
    tlv(5, utf8(pick(xml, /<cac:TaxTotal><cbc:TaxAmount currencyID="SAR">([^<]+)</, 'VAT total'))),
    tlv(6, utf8(invoice_hash)),
    tlv(7, utf8(signature)),
    tlv(8, cert.public_key),
    tlv(9, cert.signature),
  ]).toString('base64');
}

function fill(template: string, values: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(values)) out = out.replace(k, () => v);
  return out;
}

/** UTC, ZATCA's form: 2026-12-20T14:05:09Z. */
export function signingTime(now: Date = new Date()): string {
  return now.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Sign an unsigned ZATCA document (output of buildZatcaXml, without
 * UBLExtensions or QR). Returns the signed XML, its hash and the QR.
 */
export async function signZatcaXml(unsigned: string, signer: ZatcaSigner, now: Date = new Date()): Promise<SignedZatcaDocument> {
  if (unsigned.includes('<ext:UBLExtensions>')) throw new Error('signZatcaXml: the document is already signed');
  const invoice_hash = await zatcaInvoiceHash(unsigned);
  const cert = certificateInfo(signer.certificate);
  const signature = signInvoiceHash(invoice_hash, signer.private_key_pem);
  const qr = zatcaPhase2Qr(unsigned, invoice_hash, signature, cert);
  const signing_time = signingTime(now);

  const props = {
    SET_SIGN_TIMESTAMP: signing_time,
    SET_CERTIFICATE_HASH: cert.hash,
    SET_CERTIFICATE_ISSUER: cert.issuer,
    SET_CERTIFICATE_SERIAL_NUMBER: cert.serial_number,
  };
  const signed_properties_hash = hexDigestBase64(fill(SIGNED_PROPERTIES_FOR_SIGNING, props));
  const extension = fill(UBL_EXTENSION, {
    SET_INVOICE_HASH: invoice_hash,
    SET_SIGNED_PROPERTIES_HASH: signed_properties_hash,
    SET_DIGITAL_SIGNATURE: signature,
    SET_CERTIFICATE: cleanCertificate(signer.certificate),
    SET_SIGNED_PROPERTIES_XML: fill(SIGNED_PROPERTIES_IN_DOCUMENT, props),
  });

  const rootEnd = unsigned.indexOf('>', unsigned.indexOf('<Invoice ')) + 1;
  const sigStart = unsigned.indexOf('<cac:Signature>');
  if (rootEnd <= 0 || sigStart < 0) throw new Error('signZatcaXml: not a ZATCA document');
  const qrRef = `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  const xml = unsigned.slice(0, rootEnd)
    + `<ext:UBLExtensions>${extension}</ext:UBLExtensions>`
    + unsigned.slice(rootEnd, sigStart) + qrRef + unsigned.slice(sigStart);

  return { xml, invoice_hash, qr, signing_time };
}
