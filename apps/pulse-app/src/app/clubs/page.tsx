'use client';
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useHydratedTranslation } from '@/lib/useHydratedTranslation';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { ApiClient } from '@packages/api-client/client';
import type { components } from '@packages/api-client/schema';
import { ClubFlow } from '@packages/app-core/venues/flow';
import type { Transport } from '@packages/app-core/venues/domain';
import { Item } from './Controls';
import { directory, places } from './location';
import { useDataProvider } from '@/core/DataProviderContext';
import styles from './clubs.module.css';

function Clubs() {
  const { user, loading, isAdmin, isOrganizer, reloadSession } = useDataProvider(),
    uid = user?.properties.id ?? '';
  const router = useRouter(),
    params = useSearchParams(),
    id = params.get('id') ?? '',
    workspace = params.get('workspace') ?? '',
    tool = params.get('tool') ?? '',
    inbox = params.get('inbox') === '1',
    object = params.get('object') ?? undefined,
    fromStudio = !!tool || params.get('from') === 'studio',
    { hydrated, i18n } = useHydratedTranslation(),
    ro = hydrated && i18n.language.startsWith('ro');
  const flow = useMemo(() => {
    const api = ApiClient.instance;
    const commands: Transport = {
      directory,
      places,
      contact: isOrganizer ? user?.properties.email : undefined,
      public: (id) => api.get('/venues/{id}', { params: { path: { id } }, cache: 'no-store' }),
      mine: () => api.get('/users/me/venues', { cache: 'no-store' }),
      reloadSession,
      space: (id, cursor, programCursor) =>
        api.get('/users/me/venues/{id}', {
          params: { path: { id }, query: { cursor, programCursor } },
          cache: 'no-store',
        }),
      reviews: () => router.push('/admin/venues'),
      change: (body, admin) =>
        admin
          ? api.post('/admin/venues', { body: body as components['schemas']['VenueReview'] })
          : api.post('/users/me/venues', { body: body as components['schemas']['VenueAction'] }),
      uuid: () => crypto.randomUUID(),
      drafts: {
        read: async (key) => localStorage.getItem(key),
        write: async (key, value) => {
          if (value == null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        },
      },
      invalidate: () => router.refresh(),
      leave: () => router.replace(fromStudio && isOrganizer ? '/studio/account' : '/users/me'),
      event: (id) => router.push('/events/' + id),
      organize: (venue) => {
        sessionStorage.setItem('club-picker:' + uid, venue.id);
        router.push('/studio/editor');
      },
      remember: (id) => sessionStorage.setItem('club:' + uid, id),
    };
    return new ClubFlow(commands, ro, uid, isAdmin, (work, ms) => setTimeout(work, ms), isOrganizer);
  }, [uid, ro, isAdmin, isOrganizer, router, fromStudio, user?.properties.email, reloadSession]);
  useSyncExternalStore(flow.subscribe, flow.snapshot, flow.snapshot);
  useEffect(() => {
    if (!hydrated || loading) return;
    if (!uid && !id) {
      router.replace('/login?returnTo=%2Fclubs');
      return;
    }
    flow.start(
      id,
      fromStudio ? workspace : (sessionStorage.getItem('club:' + uid) ?? ''),
      tool,
      inbox,
      object,
    );
    const protect = (e: BeforeUnloadEvent) => {
      flow.checkpoint();
      if (flow.protecting) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const back = () => {
      if (!flow.interceptBack) return;
      window.history.pushState({ ...window.history.state, venueStep: true }, '', window.location.href);
      flow.back();
    };
    window.addEventListener('popstate', back);
    window.addEventListener('pagehide', flow.checkpoint);
    window.addEventListener('blur', flow.checkpoint);
    window.addEventListener('beforeunload', protect);
    window.addEventListener('focus', flow.resume);
    return () => {
      flow.stop();
      window.removeEventListener('pagehide', flow.checkpoint);
      window.removeEventListener('blur', flow.checkpoint);
      window.removeEventListener('popstate', back);
      window.removeEventListener('beforeunload', protect);
      window.removeEventListener('focus', flow.resume);
    };
  }, [flow, id, loading, router, uid, tool, workspace, fromStudio, inbox, object, hydrated]);
  const intercept = flow.interceptBack;
  useEffect(() => {
    // Pop the same-URL guard once the draft is safe. Otherwise the next
    // browser Back simply returns to an identical editor entry.
    if (intercept && !window.history.state?.venueStep) {
      window.history.pushState({ ...window.history.state, venueStep: true }, '', window.location.href);
    } else if (!intercept && window.history.state?.venueStep) {
      window.history.back();
    }
  }, [intercept]);
  const controls = flow.controls();
  const preview = controls.find((c) => c.kind === 'preview');
  const steps = controls.find((c) => c.kind === 'chips' && c.variant === 'steps');
  const footer = flow.footer;
  const full = preview?.kind === 'preview' && preview.preview.spec.expanded;
  const screen = flow.key;
  const [sheet, setSheet] = useState(1);
  const dragStart = useRef(0);
  const focus = preview?.preview.spec;
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    section.current?.scrollTo(0, 0);
  }, [focus?.mode, focus?.roomId, focus?.objectIds?.join(','), focus?.zone]);
  const scroll = useRef(new Map<string, number>());
  useEffect(() => {
    const key = uid + '/' + screen;
    window.scrollTo(0, scroll.current.get(key) ?? 0);
    const save = () => scroll.current.set(key, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, [screen, uid]);
  return (
    <main className={styles.page}>
      <div className={styles.shell} data-editor={!!preview || undefined}>
        <header>
          {preview && (
            <img
              className={styles.brand}
              alt="SPOTTR Studio"
              width={118}
              height={28}
              src="/spottr-studio-logo.svg"
            />
          )}
          <button type="button" onClick={flow.back} aria-label={ro ? 'Înapoi' : 'Back'}>
            <ArrowLeft size={21} />
          </button>
          <div className={styles.title}>
            <h1>{flow.title}</h1>
            {flow.page === 'design' && <small>{ro ? 'Editor 3D' : '3D studio'}</small>}
          </div>
          {flow.saveStatus ? (
            <span>{flow.saveStatus}</span>
          ) : flow.busy ? (
            <RotateCw size={18} aria-label="…" />
          ) : (
            <span>SPOTTR</span>
          )}
        </header>
        <div
          className={preview ? styles.workbench : undefined}
          data-expanded={full || undefined}
          data-sheet={sheet}
        >
          {preview && (
            <div className={styles.viewport}>
              <Item item={preview} />
            </div>
          )}
          <div className={preview ? styles.panel : undefined}>
            {preview && !full && (
              <button
                type="button"
                className={styles.handle}
                aria-label={ro ? 'Redimensionează panoul' : 'Resize panel'}
                onPointerDown={(e) => {
                  dragStart.current = e.clientY;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerUp={(e) => {
                  const dy = dragStart.current - e.clientY;
                  if (Math.abs(dy) > 18) setSheet((n) => Math.max(0, Math.min(2, n + Math.sign(dy))));
                }}
                onClick={(e) => {
                  if (!e.detail || Math.abs(e.clientY - dragStart.current) <= 18)
                    setSheet((n) => (n + 1) % 3);
                }}
              />
            )}
            {steps && <Item item={steps} />}
            <section ref={section} key={screen} aria-busy={flow.busy}>
              {controls
                .filter((c) => c.kind !== 'preview' && c !== steps)
                .map((c, i) => (
                  <Item item={c} key={c.testID ?? c.kind + i} />
                ))}
            </section>
            {footer && <Item item={footer} />}
          </div>
        </div>
      </div>
    </main>
  );
}
export default function Page() {
  return (
    <Suspense>
      <Clubs />
    </Suspense>
  );
}
