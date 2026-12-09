/**
 * B3 — Arabic beside the English labels on printed documents of Saudi
 * companies (ZATCA: a tax invoice must be in Arabic; other languages may sit
 * beside it). Other countries print exactly as before.
 */
const AR: Record<string, string> = {
  'Bill To': 'العميل',
  'Ship To': 'الشحن إلى',
  'Date': 'التاريخ',
  'Due': 'الاستحقاق',
  'Ref': 'المرجع',
  'Line Items': 'البنود',
  'SKU': 'الرمز',
  'Description': 'الوصف',
  'Qty': 'الكمية',
  'Unit price': 'سعر الوحدة',
  'Disc': 'الخصم',
  'Amount': 'المبلغ',
  'Subtotal': 'المجموع قبل الضريبة',
  'Discount': 'الخصم',
  'VAT': 'ضريبة القيمة المضافة',
  'Round Off': 'التقريب',
  'Shipping': 'الشحن',
  'TOTAL': 'الإجمالي شامل الضريبة',
  'Amount paid': 'المبلغ المدفوع',
  'Balance due': 'الرصيد المستحق',
  'Rate': 'النسبة',
  'Taxable': 'المبلغ الخاضع للضريبة',
  'VAT Summary': 'ملخص الضريبة',
  'Payment Terms': 'شروط الدفع',
  'Payment Details': 'تفاصيل الدفع',
  'Authorised Signatory': 'التوقيع المعتمد',
  'VAT No.': 'الرقم الضريبي',
  'TRN': 'الرقم الضريبي',
  'Salesperson': 'مندوب المبيعات',
  'Client Details': 'بيانات العميل',
  'Client Name': 'اسم العميل',
  'Document No.': 'رقم المستند',
  'Issue Date': 'تاريخ الإصدار',
  'Reference': 'المرجع',
  'Item Description': 'وصف البند',
  'Grand Total': 'الإجمالي شامل الضريبة',
  'Amount Paid': 'المبلغ المدفوع',
  'Balance Due': 'الرصيد المستحق',
  'Authorized Signatory': 'التوقيع المعتمد',
  'Warehouse': 'المستودع',
};

/** Saudi companies print Arabic beside English. */
export const printsArabic = (country: string | null | undefined) => (country ?? '').toUpperCase() === 'SA';

/** Returns a labeller: for Saudi companies "English · العربية", else English. */
export function printLabels(country: string | null | undefined): (en: string) => string {
  if (!printsArabic(country)) return (en) => en;
  return (en) => (AR[en] ? `${en} · ${AR[en]}` : en);
}
