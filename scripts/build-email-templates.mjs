/**
 * Builds the sign-in emails Supabase sends (sign-up confirmation, password
 * reset, sign-in link, email change, verification code) into
 * supabase/templates/*.html, all from one layout so they always match.
 *
 *   node scripts/build-email-templates.mjs
 *
 * The look follows the website (black on warm grey, the dashboard colours as
 * the only colour, the orange mark). Emails cannot use the app's CSS, so
 * everything is inline and table-based: Gmail, Outlook and Apple Mail all
 * draw tables, few draw anything newer.
 *
 * Supabase fills in {{ .ConfirmationURL }}, {{ .Token }}, {{ .Email }},
 * {{ .NewEmail }} and {{ .Data.first_name }} (set at sign-up). To go live,
 * paste each file into Supabase → Authentication → Emails, with the subject
 * printed by this script.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../supabase/templates');
const SITE = 'https://www.stockbolt.online';
const LOGO = `${SITE}/email/stockbolt-mark.png`;
const SUPPORT_EMAIL = 'linqora@stockbolt.online';

const C = {
  ink: '#141413', text: '#3A3A36', muted: '#62625D', page: '#EDEDE8',
  card: '#FFFFFF', subtle: '#F6F6F3', border: '#DCDCD5',
  // The dashboard colours, in the landing page's order: sales, buying,
  // stock, cash, payables.
  stripe: ['#257DE0', '#E76624', '#00A888', '#0AAC23', '#E24D8B'],
};
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const FONT_AR = "Tajawal,'Segoe UI',Tahoma,Arial,sans-serif";

const greeting = `{{ if .Data.first_name }}Hi {{ .Data.first_name }},{{ else }}Hi there,{{ end }}`;

/** A pill button that keeps its shape in Outlook too (VML for Outlook, a padded link elsewhere). */
function button(label, href, width = 260) {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
  <tr><td align="center" bgcolor="${C.ink}" style="border-radius:999px;" class="sb-btn">
    <!--[if mso]>
    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${href}" style="height:52px;v-text-anchor:middle;width:${width}px;" arcsize="50%" stroke="f" fillcolor="${C.ink}">
      <center style="color:#FFFFFF;font-family:Arial,sans-serif;font-size:16px;font-weight:600;">${label}</center>
    </v:roundrect>
    <![endif]-->
    <!--[if !mso]><!-- -->
    <a href="${href}" target="_blank" style="display:inline-block;padding:16px 34px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;background:${C.ink};mso-hide:all;" class="sb-btn sb-btn-text">${label}</a>
    <!--<![endif]-->
  </td></tr>
</table>`;
}

/** The six-digit code, shown big and easy to copy. */
function codeBlock() {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
  <tr><td align="center" style="padding:18px 30px;background:${C.subtle};border:1px solid ${C.border};border-radius:16px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:34px;line-height:40px;font-weight:600;letter-spacing:10px;color:${C.ink};" class="sb-code">{{ .Token }}</td></tr>
</table>`;
}

const stripe = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
  ${C.stripe.map((c) => `<td height="4" style="height:4px;line-height:4px;font-size:0;background:${c};">&nbsp;</td>`).join('')}
</tr></table>`;

function steps(items) {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;">
  ${items.map(([title, body], i) => `
  <tr>
    <td width="36" valign="top" style="padding:10px 0;">
      <div style="width:26px;height:26px;line-height:26px;border-radius:999px;background:${C.stripe[i]};color:#FFFFFF;font-family:${FONT};font-size:13px;font-weight:600;text-align:center;">${i + 1}</div>
    </td>
    <td valign="top" style="padding:10px 0;font-family:${FONT};">
      <div style="font-size:15px;line-height:22px;font-weight:600;color:${C.ink};" class="sb-ink">${title}</div>
      <div style="font-size:14px;line-height:21px;color:${C.muted};" class="sb-muted">${body}</div>
    </td>
  </tr>`).join('')}
</table>`;
}

/**
 * @param o.preheader  the grey line inbox lists show after the subject
 * @param o.eyebrow    small line above the headline
 * @param o.title      headline in the dark band
 * @param o.intro      paragraph under the greeting
 * @param o.action     the button or code block
 * @param o.linkNote   whether to print the "button not working?" link
 * @param o.extra      optional block under the action (next steps)
 * @param o.safety     the "didn't ask for this?" line
 * @param o.ar         { title, body, action } — the short Arabic section
 */
function layout(o) {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${o.title}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
  body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%;}
  a{color:${C.ink};}
  @media (max-width:620px){
    .sb-wrap{padding:16px 10px!important;}
    .sb-pad{padding-left:24px!important;padding-right:24px!important;}
    .sb-title{font-size:26px!important;line-height:32px!important;}
  }
  @media (prefers-color-scheme:dark){
    .sb-page{background:#111110!important;}
    .sb-card{background:#1C1C1A!important;border-color:#363632!important;}
    .sb-ink{color:#ECECE6!important;}
    .sb-text{color:#B4B4AC!important;}
    .sb-muted{color:#A0A098!important;}
    .sb-soft{background:#282825!important;border-color:#363632!important;}
    .sb-btn{background:#E6E6E0!important;}
    .sb-btn-text{color:#141413!important;}
    .sb-line{border-color:#363632!important;}
    .sb-code{background:#282825!important;border-color:#363632!important;color:#ECECE6!important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};" class="sb-page">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};opacity:0;">${o.preheader}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};" class="sb-page">
<tr><td align="center" class="sb-wrap" style="padding:36px 16px;">

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
    <!-- Brand -->
    <tr><td style="padding:0 6px 20px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td valign="middle"><a href="${SITE}" target="_blank"><img src="${LOGO}" width="36" height="36" alt="StockBolt" style="display:block;border:0;border-radius:9px;"></a></td>
        <td valign="middle" style="padding-left:10px;font-family:${FONT};font-size:18px;font-weight:600;color:${C.ink};letter-spacing:-0.2px;" class="sb-ink">StockBolt</td>
      </tr></table>
    </td></tr>

    <!-- Card -->
    <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:20px;overflow:hidden;" class="sb-card">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <!-- Dark band, as on the dashboard banner -->
        <tr><td bgcolor="${C.ink}" style="background:${C.ink};border-radius:19px 19px 0 0;padding:36px 40px 32px;" class="sb-pad">
          <div style="font-family:${FONT};font-size:13px;line-height:18px;font-weight:500;color:#B4B4AC;">${o.eyebrow}</div>
          <div class="sb-title" style="font-family:${FONT};font-size:30px;line-height:36px;font-weight:600;color:#FFFFFF;letter-spacing:-0.5px;padding-top:8px;">${o.title}</div>
        </td></tr>
        <tr><td style="font-size:0;line-height:0;">${stripe}</td></tr>

        <!-- Body -->
        <tr><td class="sb-pad" style="padding:34px 40px 8px;font-family:${FONT};">
          <p style="margin:0 0 12px;font-size:16px;line-height:24px;font-weight:600;color:${C.ink};" class="sb-ink">${greeting}</p>
          <p style="margin:0 0 28px;font-size:16px;line-height:25px;color:${C.text};" class="sb-text">${o.intro}</p>
          ${o.action}
          ${o.linkNote ? `
          <p style="margin:26px 0 0;font-size:13px;line-height:20px;color:${C.muted};text-align:center;" class="sb-muted">Button not working? Copy this link into your browser:<br>
            <a href="{{ .ConfirmationURL }}" target="_blank" style="color:${C.ink};word-break:break-all;" class="sb-ink">{{ .ConfirmationURL }}</a></p>` : ''}
        </td></tr>

        ${o.extra ? `<tr><td class="sb-pad" style="padding:26px 40px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.border};" class="sb-line"><tr><td style="padding-top:22px;font-family:${FONT};">${o.extra}</td></tr></table>
        </td></tr>` : ''}

        <!-- Safety note -->
        <tr><td class="sb-pad" style="padding:26px 40px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="background:${C.subtle};border:1px solid ${C.border};border-radius:14px;padding:14px 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};" class="sb-soft sb-muted">
              <strong style="color:${C.ink};font-weight:600;" class="sb-ink">Didn't ask for this?</strong> ${o.safety}
            </td>
          </tr></table>
        </td></tr>

        <!-- Arabic -->
        <tr><td class="sb-pad" dir="rtl" style="padding:26px 40px 36px;text-align:right;font-family:${FONT_AR};">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.border};" class="sb-line"><tr><td dir="rtl" style="padding-top:22px;text-align:right;font-family:${FONT_AR};">
            <div lang="ar" style="font-size:17px;line-height:26px;font-weight:600;color:${C.ink};" class="sb-ink">${o.ar.title}</div>
            <div lang="ar" style="font-size:15px;line-height:25px;color:${C.text};padding-top:4px;" class="sb-text">${o.ar.body}</div>
            ${o.ar.action ? `<div style="padding-top:12px;"><a href="{{ .ConfirmationURL }}" target="_blank" lang="ar" style="font-size:15px;font-weight:600;color:${C.ink};" class="sb-ink">${o.ar.action} &larr;</a></div>` : ''}
          </td></tr></table>
        </td></tr>
      </table>
    </td></tr>

    <!-- Footer -->
    <tr><td align="center" style="padding:24px 16px 8px;font-family:${FONT};font-size:12px;line-height:19px;color:${C.muted};" class="sb-muted">
      Sent to {{ .Email }} by StockBolt, the business software for small businesses.<br>
      Questions? Write to <a href="mailto:${SUPPORT_EMAIL}" style="color:${C.muted};" class="sb-muted">${SUPPORT_EMAIL}</a> · <a href="${SITE}" target="_blank" style="color:${C.muted};" class="sb-muted">stockbolt.online</a>
    </td></tr>
  </table>

</td></tr>
</table>
</body>
</html>
`;
}

const ignore = 'You can safely ignore this email — nothing changes until the button is pressed.';
const ignoreAr = 'إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة بأمان.';

export const TEMPLATES = [
  {
    file: 'confirmation.html',
    where: 'Confirm sign up',
    subject: 'Confirm your email to start using StockBolt',
    html: layout({
      preheader: 'One click and your StockBolt account is ready.',
      eyebrow: 'Welcome to StockBolt',
      title: 'Confirm your email',
      intro: 'Thanks for signing up. Confirm this is your email address and your account is ready to use. The link works once.',
      action: button('Confirm my email', '{{ .ConfirmationURL }}'),
      linkNote: true,
      extra: `
        <div style="font-size:15px;line-height:22px;font-weight:600;color:${C.ink};" class="sb-ink">What happens next</div>
        ${steps([
          ['Tell us about your business', 'Country, currency and tax are set up for you in a few short steps.'],
          ['Add your products and customers', 'Type them in or import them from a spreadsheet.'],
          ['Send your first invoice', 'Your books, stock and reports update by themselves.'],
        ])}`,
      safety: 'Someone may have typed your address by mistake. ' + ignore,
      ar: {
        title: 'أكّد بريدك الإلكتروني',
        body: 'شكرًا لتسجيلك في StockBolt. اضغط الزر أعلاه لتأكيد بريدك الإلكتروني وبدء استخدام حسابك. ' + ignoreAr,
        action: 'تأكيد البريد الإلكتروني',
      },
    }),
  },
  {
    file: 'recovery.html',
    where: 'Reset password',
    subject: 'Reset your StockBolt password',
    html: layout({
      preheader: 'Choose a new password for your StockBolt account.',
      eyebrow: 'Account security',
      title: 'Reset your password',
      intro: 'We received a request to reset the password for your StockBolt account. Press the button to choose a new one. The link works once.',
      action: button('Choose a new password', '{{ .ConfirmationURL }}'),
      linkNote: true,
      safety: 'Your password stays the same. ' + ignore,
      ar: {
        title: 'إعادة تعيين كلمة المرور',
        body: 'تلقّينا طلبًا لإعادة تعيين كلمة المرور لحسابك. اضغط الزر أعلاه لاختيار كلمة مرور جديدة. ' + ignoreAr,
        action: 'اختيار كلمة مرور جديدة',
      },
    }),
  },
  {
    file: 'magic_link.html',
    where: 'Magic link',
    subject: 'Your StockBolt sign-in link',
    html: layout({
      preheader: 'Press the button to sign in to StockBolt.',
      eyebrow: 'Sign in',
      title: 'Your sign-in link',
      intro: 'Press the button to sign in to StockBolt on this device. The link works once.',
      action: button('Sign in to StockBolt', '{{ .ConfirmationURL }}'),
      linkNote: true,
      safety: 'No one can sign in without this link. ' + ignore,
      ar: {
        title: 'رابط تسجيل الدخول',
        body: 'اضغط الزر أعلاه لتسجيل الدخول إلى StockBolt. ' + ignoreAr,
        action: 'تسجيل الدخول',
      },
    }),
  },
  {
    file: 'email_change.html',
    where: 'Change email address',
    subject: 'Confirm your new email address',
    html: layout({
      preheader: 'Confirm the new email address for your StockBolt account.',
      eyebrow: 'Account security',
      title: 'Confirm your new email',
      intro: 'You asked to change the email for your StockBolt account from {{ .Email }} to {{ .NewEmail }}. Press the button to confirm.',
      action: button('Confirm new email', '{{ .ConfirmationURL }}'),
      linkNote: true,
      safety: 'Your email stays the same. ' + ignore,
      ar: {
        title: 'تأكيد البريد الإلكتروني الجديد',
        body: 'طلبت تغيير البريد الإلكتروني لحسابك في StockBolt. اضغط الزر أعلاه للتأكيد. ' + ignoreAr,
        action: 'تأكيد البريد الجديد',
      },
    }),
  },
  {
    file: 'reauthentication.html',
    where: 'Reauthentication',
    subject: 'Your StockBolt verification code',
    html: layout({
      preheader: 'Your StockBolt verification code is inside.',
      eyebrow: 'Account security',
      title: 'Your verification code',
      intro: 'Enter this code in StockBolt to confirm it is you. Never share it — StockBolt staff will never ask for it.',
      action: codeBlock(),
      linkNote: false,
      safety: 'Someone may know your password. Change it now with \u201CForgot password\u201D on the sign-in page.',
      ar: {
        title: 'رمز التحقق',
        body: 'أدخل هذا الرمز في StockBolt لتأكيد هويتك. لا تشاركه مع أي شخص.',
        action: '',
      },
    }),
  },
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true });
  for (const t of TEMPLATES) {
    writeFileSync(join(OUT, t.file), t.html);
    console.log(`${t.where.padEnd(22)} subject: ${t.subject}  →  supabase/templates/${t.file}`);
  }
}
