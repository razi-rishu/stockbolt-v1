/** What's new — opened from the bell and from Help & support. Shows only what this user and company can use. */
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/store/auth';
import { useEnabledModules } from '@/hooks/use-enabled-modules';
import { usePartRules } from '@/hooks/use-part-rules';
import { WHATS_NEW_DATE, whatsNewItems } from '@/lib/whats-new';
import { formatDate } from '@/lib/locale';
import { OceanPage } from '@/components/ocean-list';
import '@/styles/stockbolt-ocean-teal.css';

export default function WhatsNewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  const permissions = useAuthStore((s) => s.permissions);
  const { ready, modules } = useEnabledModules();
  const part_rules = usePartRules();
  const items = ready ? whatsNewItems({ role, permissions, modules, part_rules }) : [];

  return (
    <OceanPage testid="whats-new" narrow title={t('whatsNew.title')} subtitle={<bdi dir="ltr">{formatDate(WHATS_NEW_DATE)}</bdi>}>
      <ul className="sb-card" style={{ listStyle: 'none', margin: 0, padding: '4px 20px' }}>
        {items.map((i, n) => (
          <li key={i.key} data-testid={`new-${i.key}`}
            style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: '16px 0', borderTop: n ? '1px solid var(--sb-border)' : undefined }}>
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--sb-text)' }}>{t(`whatsNew.${i.key}`)}</h2>
              <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--sb-text-secondary)' }}>{t(`whatsNew.${i.key}_text`)}</p>
            </div>
            <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => navigate(i.to)}
              aria-label={`${t('whatsNew.open')}: ${t(`whatsNew.${i.key}`)}`}>{t('whatsNew.open')}</button>
          </li>
        ))}
      </ul>
    </OceanPage>
  );
}
