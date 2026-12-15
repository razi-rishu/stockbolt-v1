/** A link that opens the person's email app with everything filled in. */
export function mailtoLink(to: string, subject: string, body: string): string {
  // CRLF is the line break RFC 6068 asks for; Outlook joins the lines without it.
  const text = body.replace(/\r?\n/g, '\r\n');
  return `mailto:${encodeURIComponent(to.trim()).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
