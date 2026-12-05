import { ArrowRight, KeyRound, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PublicGroup, TeamStateView } from '../types.ts';
import { unlockAudio } from '../utils/sound.ts';
import { ReconnectingWsClient } from '../utils/wsClient.ts';

interface TeamLoginViewProps {
  initialGroupId?: number | null;
  kickedReason?: string | null;
  onSuccess: (teamToken: string, state: TeamStateView) => void;
}

export function TeamLoginView({ initialGroupId, kickedReason, onSuccess }: TeamLoginViewProps) {
  const [groups, setGroups] = useState<PublicGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>(initialGroupId ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(kickedReason ?? null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    fetch('/api/groups')
      .then((res) => res.json())
      .then((data: { groups?: PublicGroup[] }) => {
        if (!active) return;
        const list = data.groups ?? [];
        setGroups(list);
        if (list.length > 0 && selectedGroupId === '') {
          setSelectedGroupId(initialGroupId && list.some((g) => g.id === initialGroupId) ? initialGroupId : list[0].id);
        }
        setLoadingGroups(false);
      })
      .catch(() => {
        if (active) setLoadingGroups(false);
      });

    const wsClient = new ReconnectingWsClient({
      onOpen: () => {
        wsClient.send({ type: 'auth:lobby' });
      },
      onMessage: (msg) => {
        if (msg.type === 'lobby:groups' && Array.isArray(msg.groups)) {
          const list = msg.groups as PublicGroup[];
          setGroups(list);
          setLoadingGroups(false);
          setSelectedGroupId((prev) => {
            if (prev !== '' && list.some((g) => g.id === prev)) return prev;
            if (initialGroupId && list.some((g) => g.id === initialGroupId)) return initialGroupId;
            return list[0]?.id ?? '';
          });
        }
      },
      onStatusChange: () => {
        // lobby status optional
      },
    });

    return () => {
      active = false;
      wsClient.dispose();
    };
  }, [initialGroupId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    unlockAudio();
    setError(null);

    if (selectedGroupId === '') {
      setError('Please select a competition group.');
      return;
    }
    const cleanPin = pin.replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      setError('Enter the 4-digit team PIN given by your host.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/team/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: Number(selectedGroupId), pin: cleanPin }),
      });
      const data = (await res.json()) as {
        error?: string;
        teamToken?: string;
        state?: TeamStateView;
      };
      if (!res.ok || !data.teamToken || !data.state) {
        setError(data.error || 'Incorrect PIN. Please check with your host.');
        setSubmitting(false);
        return;
      }
      onSuccess(data.teamToken, data.state);
    } catch {
      setError('Network error. Check your connection and try again.');
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            Join Quiz Buzzer
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Select your venue group and enter the 4-digit team PIN from your host.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="team-group-select"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2"
            >
              Competition Group
            </label>
            {loadingGroups ? (
              <div className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
            ) : groups.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3 text-sm text-slate-500 dark:text-slate-400">
                No active groups yet. Ask the host to create a group.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-0.5">
                {groups.map((g) => {
                  const selected = selectedGroupId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(g.id);
                        setError(null);
                      }}
                      className={`min-h-[48px] w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'bg-[#0B246B] dark:bg-orange-500/15 border-[#0B246B] dark:border-orange-500 text-white dark:text-orange-300'
                          : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <span className="font-semibold truncate pr-3">{g.name}</span>
                      <span
                        className={`text-xs tabular-nums shrink-0 flex items-center gap-1.5 ${
                          selected
                            ? 'text-blue-100 dark:text-orange-300/90'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" aria-hidden="true" />
                        {g.teamCount} {g.teamCount === 1 ? 'team' : 'teams'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="team-pin-input"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2"
            >
              4-Digit Team PIN
            </label>
            <div className="relative">
              <KeyRound
                className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="team-pin-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                maxLength={4}
                placeholder="0000"
                value={pin}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                  setPin(digits);
                  if (error) setError(null);
                }}
                className="w-full h-14 pl-12 pr-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-2xl font-mono font-bold tracking-[0.45em] text-center text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || groups.length === 0}
            className="w-full min-h-[52px] rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none text-white font-semibold text-base flex items-center justify-center gap-2 transition-all shadow-sm"
          >
            <span>{submitting ? 'Joining...' : 'Enter Buzzer Room'}</span>
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
