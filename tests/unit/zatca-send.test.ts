/**
 * ZATCA Z4 sender (api/_lib/zatca/send.ts): what is recorded for each answer
 * ZATCA can give. Fake database and fake ZATCA; no network.
 */
import { describe, it, expect } from 'vitest';
import { ZatcaApi } from '../../api/_lib/zatca/api';
import { riyadhTime, sendRecorded } from '../../api/_lib/zatca/send';

type Doc = { id: string; status: string; payload: string; zatca_kind: 'standard' | 'simplified'; zatca_invoice_hash: string; zatca_uuid: string };

function fakeDb(doc: Doc) {
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const supa = {
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: doc, error: null }) }) }) }),
    rpc: async (name: string, args: Record<string, unknown>) => { rpcs.push({ name, args }); return { data: null, error: null }; },
  };
  return { supa: supa as never, rpcs };
}

function fakeZatca(status: number, body: unknown) {
  const calls: string[] = [];
  const f = async (url: string) => { calls.push(url); return { status, text: async () => JSON.stringify(body) }; };
  return { api: new ZatcaApi('sandbox', f as never), calls };
}

const M = { environment: 'sandbox' as const, private_key: 'k', token: 't', secret: 's', certificate: 'c', invoice_counter: 1, last_invoice_hash: 'h' };
const doc = (kind: 'standard' | 'simplified', status = 'sending'): Doc =>
  ({ id: 'D1', status, payload: '<Invoice/>', zatca_kind: kind, zatca_invoice_hash: 'HASH', zatca_uuid: 'U1' });

describe('ZATCA sending', () => {
  it('a tax invoice goes to clearance; the stamped copy and its QR are kept', async () => {
    const stamped = '<Invoice><cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">QRDATA</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference></Invoice>';
    const db = fakeDb(doc('standard'));
    const z = fakeZatca(200, { clearanceStatus: 'CLEARED', clearedInvoice: Buffer.from(stamped).toString('base64'), validationResults: { status: 'PASS' } });
    const r = await sendRecorded(db.supa, z.api, M, 'D1');
    expect(z.calls[0]).toMatch(/\/invoices\/clearance\/single$/);
    expect(r.status).toBe('cleared');
    expect(db.rpcs[0]).toMatchObject({ name: 'zatca_record_result', args: { p_outcome: 'accepted', p_status: 'CLEARED', p_cleared_xml: stamped, p_cleared_qr: 'QRDATA' } });
  });

  it('a simplified invoice is reported', async () => {
    const db = fakeDb(doc('simplified'));
    const z = fakeZatca(202, { reportingStatus: 'REPORTED', validationResults: { status: 'WARNING', warningMessages: [{ code: 'W1', message: 'minor' }] } });
    const r = await sendRecorded(db.supa, z.api, M, 'D1');
    expect(z.calls[0]).toMatch(/\/invoices\/reporting\/single$/);
    expect(r).toMatchObject({ status: 'reported', warnings: ['W1: minor'] });
    expect(db.rpcs[0].args).toMatchObject({ p_outcome: 'accepted', p_status: 'REPORTED', p_cleared_xml: null });
  });

  it('a refusal is recorded with ZATCA\'s reasons', async () => {
    const db = fakeDb(doc('standard'));
    const z = fakeZatca(400, { clearanceStatus: 'NOT_CLEARED', validationResults: { status: 'ERROR', errorMessages: [{ code: 'BR-KSA-08', message: 'bad buyer id' }] } });
    const r = await sendRecorded(db.supa, z.api, M, 'D1');
    expect(r.status).toBe('rejected');
    expect(db.rpcs[0].args).toMatchObject({ p_outcome: 'rejected', p_error: 'BR-KSA-08: bad buyer id' });
  });

  it('no answer (down, or login refused) leaves it waiting to be sent again', async () => {
    const db = fakeDb(doc('simplified'));
    const z = fakeZatca(401, null);
    const r = await sendRecorded(db.supa, z.api, M, 'D1');
    expect(r).toMatchObject({ status: 'waiting', errors: ['ZATCA 401'] });
    expect(db.rpcs[0].args).toMatchObject({ p_outcome: 'error', p_error: 'ZATCA 401' });
  });

  it('a document already accepted is not sent twice', async () => {
    const db = fakeDb(doc('standard', 'submitted'));
    const z = fakeZatca(200, {});
    expect((await sendRecorded(db.supa, z.api, M, 'D1')).status).toBe('already_done');
    expect(z.calls).toHaveLength(0);
    expect(db.rpcs).toHaveLength(0);
  });

  it('riyadhTime is UTC+3', () => {
    expect(riyadhTime(new Date('2026-12-11T22:30:05Z'))).toBe('01:30:05');
  });
});
