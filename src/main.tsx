import React from 'react';
import ReactDOM from 'react-dom/client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from 'i18next';
import { friendlyError } from './lib/error-message';
import { makePlain } from './lib/plain-error';
import { toast } from './store/toast';
import { noteGoodMoment } from './lib/app-review';
import App from './App';
import { setupI18n } from './i18n/config';
import { installGlobalErrorHandlers } from './lib/error-reporting';
import { installNativeOverrides } from './native/install';
import './styles/fonts';
import './index.css';

declare module '@tanstack/react-query' {
  interface Register {
    // meta.success: i18n key shown after a save worked ("Invoice saved").
    // meta.quiet: this read fails without a message (the screen says it).
    queryMeta: { quiet?: boolean };
    mutationMeta: { success?: string };
  }
}

const queryClient = new QueryClient({
  // A list that fails to load must not just look empty: say why and what to do.
  // Offline is the offline bar's job, and a refetch failure keeps the old data.
  queryCache: new QueryCache({
    onError: (err, query) => {
      makePlain(err);
      if (query.meta?.quiet || !navigator.onLine) return;
      const f = friendlyError(err);
      toast.error(`${i18n.t(f.what)} ${i18n.t(f.fix)}`, f.detail);
    },
  }),
  mutationCache: new MutationCache({
    // Runs before the screen's own onError, so the screen gets plain words.
    onError: (err) => makePlain(err),
    onSuccess: (_d, _v, _c, m) => {
      if (!m.meta?.success) return;
      toast.success(i18n.t(m.meta.success));
      // Finished work is a good moment to ask for a Play review (app only).
      if (m.meta.success !== 'toastOk.deleted' && m.meta.success !== 'toastOk.voided') noteGoodMoment();
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

// H6-P1: capture uncaught errors + unhandled promise rejections (the errors the
// React ErrorBoundary can't see) as early as possible, before anything renders.
installGlobalErrorHandlers();

// Android app only: route window.print / window.open to native equivalents.
installNativeOverrides();

// i18n initialised synchronously from bundled JSON — no async needed
setupI18n();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
