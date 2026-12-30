'use client';
import { Suspense, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { ApiClient } from '@packages/api-client/client';
import type { components } from '@packages/api-client/schema';
import { ClubFlow } from '@packages/app-core/venues/flow';
import type { Transport } from '@packages/app-core/venues/domain';
import { Item } from './Controls';
import { useDataProvider } from '@/core/DataProviderContext';
import styles from './clubs.module.css';

function Clubs() {
  const { user, loading, isAdmin, isOrganizer } = useDataProvider(),
    uid = user?.properties.id ?? '';
  const router = useRouter(),
    params = useSearchParams(),
    id = params.get('id') ?? '',
    workspace = params.get('workspace') ?? '',
    tool = params.get('tool') ?? '',
    fromStudio = !!tool || params.get('from') === 'studio',
    ro = useTranslation().i18n.language.startsWith('ro');
  const flow = useMemo(() => {
    const api = ApiClient.instance;
    const commands: Transport = {
      directory: (q, cursor) => api.get('/venues', { params: { query: { q, cursor } }, cache: 'no-store' }),
      public: (id) => api.get('/venues/{id}', { params: { path: { id } }, cache: 'no-store' }),
      mine: () => api.get('/users/me/venues', { cache: 'no-store' }),
      space: (id, cursor) =>
        api.get('/users/me/venues/{id}', { params: { path: { id }, query: { cursor } }, cache: 'no-store' }),
      reviews: () => router.push('/admin/venues'),
      change: (body, admin) =>
        admin
          ? api.post('/admin/venues', { body: body as components['schemas']['VenueReview'] })
          : api.post('/users/me/venues', { body: body as components['schemas']['VenueAction'] }),
      uuid: () => crypto.randomUUID(),
      leave: () => router.replace(fromStudio && isOrganizer ? '/studio/account' : '/users/me'),
      event: (id) => router.push('/events/' + id),
      organize: (venue) => {
        sessionStorage.setItem('club-picker:' + uid, venue.id);
        router.push('/studio/editor');
      },
      remember: (id) => sessionStorage.setItem('club:' + uid, id),
    };
    return new ClubFlow(commands, ro, uid, isAdmin, (work, ms) => setTimeout(work, ms), isOrganizer);
  }, [uid, ro, isAdmin, isOrganizer, router, fromStudio]);
  useSyncExternalStore(flow.subscribe, flow.snapshot, flow.snapshot);
  useEffect(() => {
    if (loading) return;
    if (!uid && !id) {
      router.replace('/login?returnTo=%2Fclubs');
      return;
    }
    flow.start(id, fromStudio ? workspace : sessionStorage.getItem('club:' + uid) ?? '', tool);
    window.addEventListener('focus', flow.resume);
    return () => {
      flow.stop();
      window.removeEventListener('focus', flow.resume);
    };
  }, [flow, id, loading, router, uid, tool, workspace, fromStudio]);
  const screen = flow.key;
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
      <div className={styles.shell}>
        <header>
          <button type="button" onClick={flow.back} aria-label={ro ? 'Înapoi' : 'Back'}>
            <ArrowLeft size={21} />
          </button>
          <h1>{flow.title}</h1>
          {flow.busy ? <RotateCw size={18} aria-label="…" /> : <span>SPOTTR</span>}
        </header>
        <section key={screen} aria-busy={flow.busy}>
          {flow.controls().map((c, i) => (
            <Item item={c} key={c.kind + i} />
          ))}
        </section>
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
