import type { components } from '@packages/api-client/schema';
import { message, type Control } from './domain';

type Association = components['schemas']['VenueAssociationPrivate'];
type Action = components['schemas']['VenueAction'];
type Event = Pick<components['schemas']['EventResponse'], 'id' | 'organizerId' | 'locationSelection' | 'association' | 'locationName' | 'status'>;

export function changedLocationError(cause: unknown, ro: boolean) {
  const err = cause as { message?: string; code?: string; data?: { code?: string; error?: string; message?: string } };
  const code = [err?.message, err?.code, err?.data?.code, err?.data?.error, err?.data?.message].join(' ');
  if (code.includes('LOCATION_DISPUTED')) return ro
    ? 'Locația este contestată. Alege un alt loc sau solicită reverificarea în detaliile ediției.'
    : 'This location is disputed. Choose another place or request a review in the event details.';
  return /VENUE_LOCATION_CHANGED|LOCATION_SELECTION_REQUIRED|VENUE_READ_ONLY|INVALID_LOCATION/.test(code)
    ? ro ? 'Locația s-a schimbat sau nu mai este disponibilă. Apasă Schimbă pentru a verifica adresa actuală.'
      : 'The location changed or is no longer available. Tap Change to review the current address.'
    : undefined;
}

export class EventAssociation {
  private text = '';
  private composing = false;
  private sending = false;
  private requested = false;
  private error = '';
  private retry?: { reason: string; key: string };
  constructor(private refresh: () => void) {}

  controls(event: Event, userId: string, ro: boolean, edit: (() => void) | undefined,
    uuid: () => string, post: (command: Action) => Promise<unknown>, reload: () => Promise<unknown>): Control[] {
    const link = event.association;
    if (!userId || event.organizerId !== userId || (link && link.eventId !== event.id)) return [];
    if (!link && event.locationSelection?.kind !== 'venue') return [];
    const t = (a: string, b: string) => ro ? a : b;
    const rows: Control[] = [];
    const hint = (text: string) => rows.push({ kind: 'hint', text });
    const status = (text: string) => rows.push({ kind: 'status', text, testID: 'association-status' });
    rows.push({ kind: 'heading', text: link?.venueName || event.locationName });
    if (!link || ['draft', 'scheduled'].includes(event.status)) {
      hint(t('Locația este privată până la publicare.', 'The location stays private until publication.'));
      return rows;
    }
    const disputed = link.status === 'disputed';
    const unavailable = link.status === 'unavailable';
    if (link.status === 'confirmed') {
      const by = link.origin === 'owner' ? t('Clubul tău', 'Your club')
        : ['partner', 'accept_partner'].includes(link.origin) ? t('Parteneriat', 'Partnership')
        : t('Doar această ediție', 'This edition only');
      status(t('Locație confirmată', 'Location confirmed') + ' · ' + by);
    } else if (link.status === 'pending') {
      hint(t('În așteptare. Clubul trebuie să confirme această ediție.', 'Pending. The club needs to confirm this edition.'));
    } else if (link.status === 'unclaimed') {
      hint(t('Club nerevendicat. Evenimentul folosește un pin.', 'Unclaimed club. This event uses a pin.'));
    } else if (disputed) {
      rows.push({ kind: 'warning', text: t('Locație contestată. Adresa este ascunsă. Biletele rămân valabile.',
        'Location disputed. The address is hidden. Tickets remain valid.') });
      if (link.reason) hint(link.reason);
      if (this.requested || link.reviewRequested) {
        status(t('Reverificare solicitată', 'Review requested'));
        if (link.appealReason) hint(link.appealReason);
      }
    } else if (unavailable) {
      rows.push({ kind: 'warning', text: t('Adresa clubului s-a schimbat sau nu mai este disponibilă.',
        'The club address changed or is no longer available.') });
    }
    if (disputed || unavailable) {
      if (this.sending) {
        hint(t('Se trimite…', 'Sending…'));
        return rows;
      }
      if (edit) rows.push({ kind: 'plain', testID: 'association-edit',
        text: t('Corectează locația', 'Correct location'), press: edit });
      if (disputed && link.canAppeal && !link.reviewRequested && !this.requested) {
        if (this.composing) rows.push({
          kind: 'field', testID: 'association-reason', value: this.text,
          text: t('Explică situația clubului', 'Explain the situation to the club'),
          change: value => { this.text = value; this.error = ''; this.refresh(); },
        });
        if (this.error) rows.push({ kind: 'warning', text: this.error });
        rows.push({ kind: 'action', testID: 'association-appeal',
          text: this.composing ? t('Trimite cererea', 'Submit request') : t('Solicită reverificarea', 'Request a review'),
          press: () => {
            if (!this.composing) { this.composing = true; this.refresh(); return; }
            if (!this.text.trim()) { this.error = t('Adaugă o explicație.', 'Add an explanation.'); this.refresh(); return; }
            void this.appeal(link, ro, uuid, post, reload);
          },
        });
      }
    }
    return rows;
  }
  private async appeal(link: Association, ro: boolean, uuid: () => string,
    post: (command: Action) => Promise<unknown>, reload: () => Promise<unknown>) {
    if (this.sending || this.requested) return;
    this.sending = true;
    this.error = '';
    this.refresh();
    const reason = this.text.trim();
    try {
      if (this.retry?.reason !== reason) this.retry = { reason, key: uuid() };
      await post({ action: 'appeal', venueId: link.venueId, id: link.id, revision: link.revision,
        reason, idempotencyKey: this.retry.key });
      this.requested = true;
    } catch (e) {
      this.error = message(e, ro);
    } finally {
      await reload().catch(() => undefined);
      this.sending = false;
      this.refresh();
    }
  }
}
