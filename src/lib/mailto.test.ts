import { describe, expect, it } from 'vitest';
import { mailtoLink } from './mailto';

describe('mailtoLink', () => {
  it('keeps the address readable and the line breaks whole', () => {
    expect(mailtoLink(' a+b@x.com ', 'INV & 1', 'Hi\nthere')).toBe('mailto:a%2Bb@x.com?subject=INV%20%26%201&body=Hi%0D%0Athere');
  });
  it('cannot be given a second address or header through the address field', () => {
    expect(mailtoLink('a@x.com?bcc=b@y.com', '', '')).not.toContain('?bcc');
  });
});
