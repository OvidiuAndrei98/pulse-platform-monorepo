'use client';
import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { ChevronRight } from 'lucide-react';
import { ApiClient } from '@packages/api-client/client';
import { VenueReviews, type ReviewBlock } from '@packages/app-core/admin/venues';
import { useDataProvider } from '@/core/DataProviderContext';
import { Session } from '../session';
import styles from './reviews.module.css';

export default function Page() {
  const session = useContext(Session);
  const { user } = useDataProvider();
  if (!session || !user || !session.access.permissions.includes('venueVerifications')) return null;
  return <ClubReviews key={session.user} username={user.properties.username} ro={session.ro} />;
}

function ClubReviews({ username, ro }: { username: string; ro: boolean }) {
  const model = useMemo(() => {
    const api = ApiClient.instance;
    return new VenueReviews(
      {
        list: (status, city, cursor) =>
          api.get('/admin/venues', { params: { query: { status, city, cursor } }, cache: 'no-store' }),
        cases: (cursor) => api.get('/admin/venues/cases', {params:{query:{cursor}},cache:'no-store'}),
        candidates: (q) => api.get('/venues', { params: { query: { q } }, cache: 'no-store' }),
        decide: (body) => api.post('/admin/venues', { body }),
        uuid: () => crypto.randomUUID(),
      },
      ro,
      username,
    );
  }, [ro, username]);
  useSyncExternalStore(model.subscribe, model.snapshot, model.snapshot);
  useEffect(() => {
    void model.load();
    return model.stop;
  }, [model]);
  const screen = model.screen;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  return (
    <section className={'ops-screen ' + styles.reviews} aria-busy={model.busy}>
      {screen === 'list' && <h1>{ro ? 'Verificări cluburi' : 'Club reviews'}</h1>}
      {model.busy && <p role="status">{ro ? 'Se încarcă…' : 'Loading…'}</p>}
      {model.blocks().map((block, i) => (
        <Block key={screen + block.kind + i} b={block} busy={model.busy} />
      ))}
    </section>
  );
}
function Block({ b, busy }: { b: ReviewBlock; busy: boolean }) {
  switch (b.kind) {
    case 'tabs':
      return (
        <div className={styles.filters}>
          {b.tabs.map((tab, i) => (
            <button
              key={tab.label}
              type="button"
              className={b.selected === i ? 'ops-primary' : 'ops-light'}
              aria-pressed={i === b.selected}
              onClick={tab.press}
              disabled={busy}
            >
              {tab.label}
            </button>
          ))}
        </div>
      );
    case 'buttons':
      return (
        <div className="ops-flex">
          {b.buttons.map((btn) => (
            <button
              key={btn.label}
              type="button"
              disabled={busy}
              className={btn.primary ? 'ops-primary' : 'ops-light'}
              data-danger={btn.danger}
              onClick={btn.press}
            >
              {btn.label}
            </button>
          ))}
        </div>
      );
    case 'filter':
      return (
        <form
          className={'ops-flex ' + styles.city}
          onSubmit={(e) => {
            e.preventDefault();
            b.apply.press();
          }}
        >
          <input
            aria-label={b.label}
            placeholder={b.label}
            value={b.value}
            onChange={(e) => b.change(e.target.value)}
            disabled={busy}
          />
          <button type="submit" className="ops-light" disabled={busy}>
            {b.apply.label}
          </button>
        </form>
      );
    case 'input':
      return (
        <label>
          {b.label}
          <input disabled={busy} value={b.value} onChange={(e) => b.change(e.target.value)} />
        </label>
      );
    case 'row':
      return (
        <button type="button" disabled={busy} className={styles.request} onClick={b.press}>
          <span>
            <strong>{b.name}</strong>
            <span>{b.note}</span>
            <small>{b.detail}</small>
          </span>
          <span className={styles.badge}>{b.status}</span>
          <ChevronRight size={18} aria-hidden />
        </button>
      );
    case 'title':
      return <h2 className={styles.title}>{b.text}</h2>;
    case 'facts':
      return (
        <div className="ops-row">
          <dl>
            {b.values.map(([k, v]) =>
              v ? (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </div>
      );
    case 'empty':
      return <p className="ops-empty">{b.text}</p>;
    default:
      return (
        <p role={b.kind === 'error' ? 'alert' : b.kind === 'success' ? 'status' : undefined}>{b.text}</p>
      );
  }
}
