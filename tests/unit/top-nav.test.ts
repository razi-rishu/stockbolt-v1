/** The top menu: which section is marked, and how many sections fit the bar. */
import { describe, it, expect } from 'vitest';
import { currentLink, currentSection, fitCount, type NavSection } from '@/components/top-nav';

const sec = (label: string, ...to: string[]): NavSection => ({ label, icon: null, groups: [{ items: to.map((t) => ({ to: t, label: t })) }] });
const sections: NavSection[] = [
  { label: 'Dashboard', icon: null, to: '/dashboard' },
  sec('Sales', '/sales/invoices', '/sales/credit-notes', '/pos'),
  sec('Inventory', '/products', '/products/categories'),
  sec('HR', '/hr', '/payroll/runs', '/leave', '/leave/settings'),
];
const name = (path: string) => sections[currentSection(sections, path)]?.label ?? null;

describe('current section', () => {
  it('follows documents and sub-pages', () => {
    expect(name('/dashboard')).toBe('Dashboard');
    expect(name('/sales/invoices/123')).toBe('Sales');
    expect(name('/pos')).toBe('Sales');
    expect(name('/leave/settings')).toBe('HR');
  });
  it('a page with no menu link of its own still marks its section', () => {
    expect(name('/sales/returns/9')).toBe('Sales');
    expect(name('/payroll/leave-salary/new')).toBe('HR');
  });
  it('marks nothing for pages outside the menu, and is not fooled by a shared prefix', () => {
    expect(name('/settings/company')).toBeNull();
    expect(name('/hrx')).toBeNull();
  });
  it('lights one link only: the closest', () => {
    expect(currentLink(sections, '/products/categories')).toBe('/products/categories');
    expect(currentLink(sections, '/products/42')).toBe('/products');
  });
});

describe('fitting the bar', () => {
  it('shows every everyday section when they fit beside More', () => {
    expect(fitCount([100, 100, 100], 80, 380)).toBe(3);
  });
  it('folds the tail when they do not', () => {
    expect(fitCount([100, 100, 100], 80, 379)).toBe(2);
    expect(fitCount([100, 100, 100], 80, 170)).toBe(0);
  });
});
