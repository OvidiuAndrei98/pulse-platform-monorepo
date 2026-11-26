import {useEffect, useRef, useState} from 'react';
import {GroupActionError} from '@packages/app-core/social/groups';

export type AttendanceAnswer = 'yes' | 'no' | 'unanswered';
type Failure = {value: AttendanceAnswer; key: string};
type Feedback = {scope: string; pending: AttendanceAnswer | null; failure: Failure | null};
type Options = {
  current: AttendanceAnswer;
  allowed: boolean;
  busy: boolean;
  scope: string;
  save: (value: AttendanceAnswer) => Promise<unknown>;
  getError?: () => string | null | undefined;
};

const invalidContext = new Set([
  'groups.responseContextChanged', 'groups.contextStale', 'groups.accessLost',
  'groups.sessionEnded', 'groups.invitationPending',
]);

/** Only the latest tap needs to follow an in-flight request. Each actor and
 * decision round owns its queue so stale replies cannot alter a new choice. */
export function useDirectAttendance(options: Options) {
  const {scope, current, allowed, busy} = options;
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const queue = useRef({scope, confirmed: current, shown: current, next: null as AttendanceAnswer | null, working: false});
  if (queue.current.scope !== scope) {
    queue.current = {scope, confirmed: current, shown: current, next: null, working: false};
  }
  const state = queue.current;
  if (!state.working) {
    state.shown = current;
    state.confirmed = current;
  }
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const submit = async (value: AttendanceAnswer) => {
    const active = () => alive.current && queue.current === state;
    if (!active() || !latest.current.allowed || (latest.current.busy && !state.working)) return;
    state.next = value;
    state.shown = value;
    setFeedback({scope, pending: value, failure: null});
    if (state.working) return;

    state.working = true;
    let failure: Failure | null = null;
    try {
      while (active() && latest.current.allowed && state.next !== null) {
        const answer = state.next;
        state.next = null;
        if (answer === state.confirmed) continue;
        try {
          const saved = await latest.current.save(answer);
          if (!saved) throw new GroupActionError(latest.current.getError?.() ?? 'groups.responseSaveError');
          state.confirmed = answer;
        } catch (error) {
          if (!active()) return;
          const key = error instanceof GroupActionError ? error.key : latest.current.getError?.() ?? 'groups.responseSaveError';
          if (invalidContext.has(key) || state.next === null) {
            failure = {value: answer, key};
            break;
          }
        }
      }
    } finally {
      state.working = false;
      state.next = null;
      state.shown = state.confirmed;
      if (active()) setFeedback({scope, pending: null, failure});
    }
  };

  const failure = feedback?.scope === scope ? feedback.failure : null;
  return {
    pending: feedback?.scope === scope ? feedback.pending : null,
    failure,
    choose: (value: 'yes' | 'no') => submit(state.shown === value ? 'unanswered' : value),
    retry: () => failure ? submit(failure.value) : Promise.resolve(),
    disabled: !allowed || (busy && !state.working),
  };
}
