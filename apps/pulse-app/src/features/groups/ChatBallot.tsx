"use client";

import {Check, ChevronRight} from 'lucide-react';
import {useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent} from 'react';
import {useTranslation} from 'react-i18next';
import type {OutingPlan} from '@packages/app-core/outings/model';
import {
  chooseProposal, confirmedSelection, createChatVotes, saveComparison,
  type Comparison, type Selection,
} from '@packages/app-core/social/groupComparison';
import type {GroupsStore} from '@packages/app-core/social/groups';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import s from './chatBallot.module.css';

export type ChatBallotProps = {
  ballot: Comparison;
  store: GroupsStore;
  groupId: string;
  plan: OutingPlan;
  actor?: string;
  busy: boolean;
  onEvent: (id: string) => void;
  onOpen?: () => void;
};

// A drag can still end in a native click on a large button. Let the chat
// handle scrolling and reject only the click from that pointer sequence.
function useTapGuard() {
  const press = useRef<{id:number; x:number; y:number; cancelled:boolean} | null>(null);
  const check = (event: PointerEvent) => {
    const start = press.current;
    if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
      start.cancelled = true;
    }
  };
  const cancel = () => {
    if (press.current) press.current.cancelled = true;
  };
  return {
    onPointerDownCapture(event: PointerEvent) {
      press.current = {id:event.pointerId, x:event.clientX, y:event.clientY, cancelled:!event.isPrimary};
    },
    onPointerMoveCapture: check,
    onPointerUpCapture: check,
    onPointerCancelCapture: cancel,
    onClickCapture(event: MouseEvent) {
      if (event.detail && press.current?.cancelled) {
        event.preventDefault();
        event.stopPropagation();
      }
      press.current = null;
    },
  };
}

function lightCheck(button: HTMLButtonElement) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  button.querySelector('[data-vote-light]')?.animate?.(
    [{boxShadow:'0 0 0 0 #ffffff58'}, {boxShadow:'0 0 0 9px transparent'}],
    {duration:350, easing:'ease-out'},
  );
}

function moveChoice(event: KeyboardEvent<HTMLDivElement>) {
  const step = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 :
    ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : 0;
  if (!step) return;
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role=radio][aria-disabled=false]'));
  const index = options.findIndex(option => option === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = options[(index + step + options.length) % options.length];
  next.focus();
  next.click();
}

export function ChatBallot({ballot, store, groupId, plan, actor, busy, onOpen, onEvent}: ChatBallotProps) {
  const {t} = useTranslation();
  const guard = useTapGuard();
  const {round} = ballot;
  const votes = useMemo(() => createChatVotes(store, groupId, plan.id, actor), [store, groupId, plan.id, actor, round]);
  const pending = useRef(new Set<string>());
  const lastTap = useRef(new Map<string, number>());
  const [voting, setVoting] = useState<ReadonlySet<string>>(new Set());
  const confirming = useRef(false);
  const [choosing, setChoosing] = useState(false);
  const [state, setState] = useState<Selection>({});
  const picking = choosing && ballot.canDecide;
  const selected = confirmedSelection(ballot, state.choice);
  const blocked = busy || !!state.pending || voting.size > 0;
  const error = state.error ?? (state.choice && !selected ? 'groups.responseContextChanged' : undefined);
  const digits = Math.max(1, ...ballot.options.map(item => String(item.votes).length));
  const scoreWidth = `calc(${ballot.voterWidth}px + ${digits} * max(0px, .7em - 9.8px))`;
  const hint = t(picking ? 'groups.voteSelect' : 'groups.voteHint');

  const vote = async (item: Comparison['options'][number]) => {
    if (!item.canVote || confirming.current || pending.current.has(item.key)) return;
    pending.current.add(item.key);
    setVoting(new Set(pending.current));
    setState({});
    try {
      const error = await votes.submit(ballot, item.key);
      if (error) setState({error});
    } finally {
      pending.current.delete(item.key);
      setVoting(new Set(pending.current));
    }
  };
  const confirm = async () => {
    if (!selected || !picking || blocked || confirming.current || pending.current.size) return;
    confirming.current = true;
    setState({choice:state.choice, pending:true});
    try {
      const error = await saveComparison(store, groupId, plan.id, actor, ballot, selected.key, 'choose');
      setState(error ? {choice:state.choice, error} : {});
      if (!error) setChoosing(false);
    } finally {
      confirming.current = false;
    }
  };

  const heading = <>
    <strong>{ballot.heading}</strong>
    <span>{hint}</span>
  </>;
  return <section className={s.ballot} data-testid={'group-ballot-'+plan.id} aria-label={ballot.heading}
    aria-busy={state.pending || voting.size > 0} {...guard}>
    <div className={s.head} data-testid="group-vote-head">
      {onOpen ?
        <button type="button" className={s.heading} data-testid="group-reference-compare"
          aria-label={[t('groups.viewOuting'), ballot.heading, hint].join(', ')} onClick={onOpen}>{heading}</button> :
        <div className={s.heading}>{heading}</div>}
      {ballot.canDecide && <button type="button" className={s.decide} disabled={blocked}
        data-testid={picking ? 'group-cancel-choice' : 'group-start-choice'}
        onClick={() => {
          if (confirming.current || pending.current.size) return;
          setChoosing(!picking);
          setState({});
        }}>
        {t(picking ? 'groups.voteCancel' : 'groups.voteDecide')}
        {!picking && <ChevronRight size={15} strokeWidth={1.85} aria-hidden/>}
      </button>}
    </div>
    <div className={s.list} role={picking ? 'radiogroup' : 'group'} aria-label={hint}
      onKeyDown={picking ? moveChoice : undefined}>
      {ballot.options.map(item => {
        const {option, key, slot, meta, voters, supported, canVote, ratio, count, voterLimit} = item;
        const {eventId, title, imageUrl} = option;
        const checked = picking ? key === selected?.key : supported;
        const disabled = picking ? blocked : !canVote || !!state.pending || voting.has(key) || (busy && !voting.size);
        const label = picking ? t('groups.pickEvent', {event:title}) :
          [t(supported ? 'groups.voteRemove' : 'groups.voteSupport'), title].join(' · ');
        const source = item.proposer && t('groups.ballotProposed', {name:item.proposer.username, event:title});
        const copy = <span className={s.copy}>
          <strong>{title}</strong>
          {slot && <span className={s.slot}>{slot}</span>}
          {meta && <span className={s.meta}>{meta}</span>}
        </span>;
        return <div key={key} className={s.unit} data-testid={'group-proposal-'+eventId} data-selected={checked}>
          <div className={s.scene} aria-hidden>
            {imageUrl && <img key={imageUrl} src={imageUrl} alt="" draggable={false}
              onError={event => {event.currentTarget.hidden = true}}/>}
          </div>
          {picking ? <div className={s.about} data-testid={'group-option-open-'+eventId} aria-hidden>{copy}</div> :
            <button type="button" className={s.about} data-testid={'group-option-open-'+eventId}
              aria-label={[title, slot, meta, source].filter(Boolean).join(', ')}
              onClick={() => onEvent(eventId)}>{copy}</button>}
          {/* A transient native disabled state drops keyboard focus while the vote saves. */}
          <button type="button" className={s.vote} disabled={!picking && !canVote} aria-disabled={disabled}
            data-testid={picking ? 'group-destination-'+eventId : 'group-preference-'+eventId+'-toggle'}
            role={picking ? 'radio' : undefined} aria-checked={picking ? checked : undefined}
            tabIndex={picking && item !== (selected ?? ballot.options[0]) ? -1 : undefined}
            aria-pressed={picking ? undefined : supported} aria-busy={voting.has(key)}
            aria-label={[label, slot, meta, count].filter(Boolean).join(' · ')}
            onClick={event => {
              if (disabled) return;
              if (!picking) {
                const now = performance.now();
                if (pending.current.has(key) || now - (lastTap.current.get(key) ?? -Infinity) < 260) return;
                lastTap.current.set(key, now);
              }
              lightCheck(event.currentTarget);
              if (picking) setState(chooseProposal(ballot, key));
              else void vote(item);
            }}>
            <span className={s.circle} data-testid={'group-vote-circle-'+eventId} aria-hidden>
              <span data-vote-light=""/>
              {checked && <Check size={19} strokeWidth={2.6}/>}
            </span>
            <span className={s.track} data-testid={'group-vote-track-'+eventId}>
              <span className={s.fill} data-testid={'group-vote-fill-'+eventId}
                style={{width:ratio == null ? 0 : ratio * 100 + '%'}}/>
            </span>
            <span className={s.score} data-testid={'group-vote-voters-'+eventId}
              style={{width:scoreWidth}} aria-hidden>
              {voterLimit > 0 && voters.length > 0 && <span className={s.faces}>
                {voters.slice(0, voterLimit).map(person =>
                  <MemberAvatar key={person.userId} name={person.username} uri={person.avatarUrl}/>)}
              </span>}
              <span data-testid={'group-preference-'+eventId} data-value={supported ? 'yes' : ''}>{item.votes}</span>
            </span>
          </button>
        </div>;
      })}
    </div>
    {picking && <button type="button" data-testid="group-confirm-choice" className={s.confirm}
      disabled={!selected || blocked} onClick={() => void confirm()}>
      {selected ? t('groups.pickEvent', {event:selected.option.title}) : t('groups.ballotSelect')}
    </button>}
    {state.pending && <span className={s.status} role="status">{t('common.loading')}</span>}
    {error && <p className={s.error} role="alert">{t(error)}</p>}
  </section>;
}
