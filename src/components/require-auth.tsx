import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/store/auth';
import { LegalGate } from '@/modules/legal/legal-gate';
import { SecondStep } from '@/modules/auth/second-step';
import { AccessBanner } from '@/modules/settings/billing/access-banner';

/** Wraps routes that require authentication. Redirects to /login if no session. */
export function RequireAuth() {
  const user_id = useAuthStore((s) => s.user_id);
  const second_step_due = useAuthStore((s) => s.second_step_due);
  const location = useLocation();

  if (!user_id) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // phase216 — the password was right; the authenticator code comes next.
  if (second_step_due) return <SecondStep />;

  // phase135 — every signed-in screen (setup wizard included) passes the
  // Terms gate; it is inert until documents are published.
  // phase151 — the subscription banner (ending soon / grace / read-only).
  return <LegalGate><AccessBanner /><Outlet /></LegalGate>;
}
