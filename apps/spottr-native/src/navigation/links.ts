import { parseOrganizerReturn } from '@packages/app-core/checkout/organizerReturn';
/** Normalize original web routes into the native route graph, preserving only typed destinations. */
export function nativePath(path: string) {
  const value = new URL(path.replace(/^\/+/, ''), 'https://native.invalid/'), params = value.searchParams;
  let name = value.pathname;
  if (name === '/scan' && !params.has('token')) {
    const token = new URLSearchParams(value.hash.slice(1)).get('token');
    if (token && /^[a-zA-Z0-9_-]{64}$/.test(token)) params.set('token', token);
  }
  if (name === '/organizer/return') {
    const result = parseOrganizerReturn(params);
    if (!result) return 'dashboard';
    const destination = new URLSearchParams({ organizerReturn: result.flow, returnStatus: result.status });
    if (result.flow === 'promotion') destination.set('campaignId', result.campaignId);
    return 'dashboard/' + (result.flow === 'promotion' ? 'promotions' : 'overview') + '?' + destination;
  }
  if (['/register', '/forgot-password', '/reset-password'].includes(name)) {
    params.set('mode', name === '/register' ? 'register' : name === '/forgot-password' ? 'forgot' : 'reset'); name = '/login';
  }
  if (name === '/events/mobile' && params.get('eventId')) name = '/events/' + encodeURIComponent(params.get('eventId')!);
  if (name === '/studio/editor') {
    const template = params.get('template');
    if (!params.get('eventId') && template) {
      params.set('eventId', template);
      params.delete('template');
      name = '/studio/template';
    } else name = params.get('eventId') ? '/studio/edit' : '/studio/new';
  }
  if (name === '/studio/scan') {
    const action = params.get('action');
    name = action === 'offline' ? '/studio/offline' : action === 'team' ? '/studio/team' : '/studio/scanner';
    params.delete('action');
  }
  if (name === '/studio/report') {
    const view = params.get('view');
    name = view === 'method' ? '/studio/method' : view === 'social' ? '/studio/social' : '/studio/scans';
    params.delete('view');
  }
  if (name === '/studio/desk') name = '/studio/wardrobe';
  if (name === '/events/mobile/group' && params.get('groupEventId')) name = '/events/' + encodeURIComponent(params.get('groupEventId')!) + '/group';
  if (name === '/users/mobile' && params.get('profileId')) name = '/users/' + encodeURIComponent(params.get('profileId')!);
  if (name === '/dashboard/ticket-validation') name = '/ticket-validation';
  if (name === '/dashboard/events/new') name = '/dashboard/new';
  else if (name === '/dashboard/events/mobile') { const id = params.get('dashboardEventId'); if (id) params.set('eventId', id); name = '/dashboard/event'; }
  else if (name === '/dashboard/events/edit') name = '/dashboard/edit';
  else if (/^\/dashboard\/events\/[^/]+\/edit$/.test(name)) { params.set('eventId', name.split('/')[3]!); name = '/dashboard/edit'; }
  else if (/^\/dashboard\/events\/[^/]+$/.test(name)) { params.set('eventId', name.split('/')[3]!); name = '/dashboard/event'; }
  if (name === '/organizers/stripe-connect') name = '/dashboard/stripe-info';
  if (name === '/organizers/agreement') name = '/dashboard/agreement';
  if (name === '/legal/privacy' || name === '/legal/terms') params.delete('document');
  return name.slice(1) + (params.size ? '?' + params.toString() : '');
}
