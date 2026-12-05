import { Lock, LogOut, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { TeamStateView } from '../types.ts';
import {
  playRoundOpenSound,
  playTeamBuzzSound,
  triggerVibration,
  unlockAudio,
} from '../utils/sound.ts';
import { ReconnectingWsClient, type WsConnectionStatus } from '../utils/wsClient.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface TeamBuzzerViewProps {
  teamToken: string;
  initialState: TeamStateView;
  muted: boolean;
  onToggleMute: () => void;
  onLeave: (reason?: string) => void;
}

export function TeamBuzzerView({
  teamToken,
  initialState,
  muted,
  onToggleMute,
  onLeave,
}: TeamBuzzerViewProps) {
  const [state, setState] = useState<TeamStateView>(initialState);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');
  const [localPressedRound, setLocalPressedRound] = useState<number | null>(null);
  const wsRef = useRef<ReconnectingWsClient | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    const client = new ReconnectingWsClient({
      onOpen: () => {
        client.send({ type: 'auth:team', teamToken });
      },
      onMessage: (msg) => {
        if (msg.type === 'team:state' && msg.state) {
          const nextState = msg.state as TeamStateView;
          const eventTag = msg.eventTag as { kind?: string } | null | undefined;
          if (eventTag?.kind === 'round_opened') {
            playRoundOpenSound(mutedRef.current);
          }
          if (eventTag?.kind === 'round_reset') {
            setLocalPressedRound(null);
            if (nextState.roundStatus === 'open') {
              playRoundOpenSound(mutedRef.current);
            }
          }
          setState(nextState);
          return;
        }
        if (msg.type === 'buzz:rejected') {
          setLocalPressedRound(null);
          return;
        }
        if (msg.type === 'team:kicked') {
          const reason =
            typeof msg.reason === 'string' ? msg.reason : 'Your team session ended.';
          onLeave(reason);
        }
      },
      onStatusChange: (status) => {
        setWsStatus(status);
      },
    });

    wsRef.current = client;
    return () => {
      client.dispose();
      wsRef.current = null;
    };
  }, [teamToken, onLeave]);

  const hasBuzzed = state.myBuzzRank !== null || localPressedRound === state.currentRound;
  const isFirst = state.myBuzzRank === 1;
  const isOpen = state.roundStatus === 'open';
  const canPress = isOpen && !hasBuzzed && wsStatus === 'connected';

  function handleBuzz() {
    unlockAudio();
    if (!canPress) return;
    setLocalPressedRound(state.currentRound);
    playTeamBuzzSound(muted);
    triggerVibration(90);
    wsRef.current?.send({ type: 'team:buzz' });
  }

  let statusHeadline = '';
  let statusSubline = '';
  let statusTone = '';

  if (isFirst) {
    statusHeadline = 'You Buzzed First!';
    statusSubline = `Question ${state.currentRound} · Locked in at #1`;
    statusTone = 'text-emerald-600 dark:text-emerald-400';
  } else if (hasBuzzed) {
    statusHeadline =
      state.firstBuzzTeamName && state.firstBuzzTeamId !== state.teamId
        ? `Too late — ${state.firstBuzzTeamName} was first`
        : 'Buzzed!';
    statusSubline =
      state.myBuzzRank !== null
        ? `Your rank: #${state.myBuzzRank} · +${state.myDeltaMs?.toFixed(1)} ms`
        : 'Confirming with server...';
    statusTone = 'text-amber-600 dark:text-amber-400';
  } else if (state.roundStatus === 'open') {
    statusHeadline = 'Buzzers Open';
    statusSubline =
      state.firstBuzzTeamName
        ? `${state.firstBuzzTeamName} buzzed first — tap to queue`
        : `Question ${state.currentRound} · Tap immediately`;
    statusTone = 'text-orange-600 dark:text-orange-400';
  } else if (state.roundStatus === 'waiting') {
    statusHeadline = 'Waiting for Host';
    statusSubline = `Question ${state.currentRound} · Buzzers unlock when host starts`;
    statusTone = 'text-slate-600 dark:text-slate-400';
  } else {
    statusHeadline = 'Buzzers Locked';
    statusSubline = `Question ${state.currentRound} · Hold on for next round`;
    statusTone = 'text-slate-600 dark:text-slate-400';
  }

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 dark:bg-[#070D1F] text-slate-900 dark:text-slate-100">
      {/* Compact Sticky Top Bar (< 10% mobile viewport height) */}
      <header className="h-14 shrink-0 px-4 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1226]/95 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size="sm" />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate text-slate-900 dark:text-white leading-tight">
              {state.teamName}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate leading-tight">
              {state.groupName} · Q{state.currentRound}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={`flex items-center gap-1.5 text-xs font-medium px-2 py-1 ${
              wsStatus === 'connected'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
            title={wsStatus === 'connected' ? 'Live WebSocket connected' : 'Reconnecting'}
          >
            {wsStatus === 'connected' ? (
              <Wifi className="w-4 h-4" aria-hidden="true" />
            ) : (
              <WifiOff className="w-4 h-4 animate-pulse" aria-hidden="true" />
            )}
            <span className="hidden sm:inline whitespace-nowrap">
              {wsStatus === 'connected' ? 'Live' : 'Reconnecting'}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => onLeave()}
            aria-label="Leave room"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Thumb-Friendly Buzzer Stage */}
      <main className="flex-1 flex flex-col items-center justify-between px-4 py-5 sm:py-8 max-w-2xl w-full mx-auto">
        {/* Status Headline */}
        <div className="text-center space-y-1 max-w-md">
          <div className={`text-xl sm:text-2xl font-display font-bold tracking-tight ${statusTone}`}>
            {statusHeadline}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">{statusSubline}</p>
        </div>

        {/* Giant Tactile Buzzer Button */}
        <div className="my-auto py-4 flex items-center justify-center w-full">
          <div className="relative flex items-center justify-center">
            {canPress && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-orange-500/35 animate-buzzer-ripple pointer-events-none"
              />
            )}

            <motion.button
              type="button"
              data-no-click-sound="true"
              onPointerDown={(e) => {
                if (canPress) {
                  e.preventDefault();
                  handleBuzz();
                }
              }}
              onClick={() => {
                if (canPress) handleBuzz();
              }}
              disabled={!canPress}
              whileTap={canPress ? { scale: 0.93 } : undefined}
              aria-label={canPress ? 'Press Buzzer' : statusHeadline}
              className={`relative w-[min(78vw,320px)] h-[min(78vw,320px)] sm:w-[340px] sm:h-[340px] rounded-full flex flex-col items-center justify-center select-none transition-all border-8 ${
                isFirst
                  ? 'bg-emerald-600 border-emerald-400/50 text-white shadow-[0_20px_50px_-12px_rgba(22,163,74,0.65)]'
                  : hasBuzzed
                  ? 'bg-[#0B246B] border-blue-400/30 text-white shadow-lg'
                  : canPress
                  ? 'bg-gradient-to-b from-orange-400 via-orange-500 to-orange-600 border-orange-300/60 text-white shadow-[0_24px_60px_-10px_rgba(249,115,22,0.7)] cursor-pointer'
                  : 'bg-slate-200 dark:bg-slate-800/90 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed'
              }`}
            >
              {isFirst ? (
                <>
                  <span className="font-mono text-lg font-bold tracking-wider opacity-90">RANK #1</span>
                  <span className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight mt-1">
                    FIRST!
                  </span>
                </>
              ) : hasBuzzed ? (
                <>
                  <span className="font-mono text-base font-bold opacity-90">
                    {state.myBuzzRank ? `RANK #${state.myBuzzRank}` : 'SENT'}
                  </span>
                  <span className="font-display text-4xl font-extrabold tracking-tight mt-1">
                    BUZZED!
                  </span>
                  {state.firstBuzzTeamName && state.firstBuzzTeamId !== state.teamId && (
                    <span className="mt-2 px-4 text-xs sm:text-sm font-medium text-blue-100 text-center">
                      {state.firstBuzzTeamName} was first
                    </span>
                  )}
                </>
              ) : canPress ? (
                <>
                  <span className="font-display text-5xl sm:text-6xl font-extrabold tracking-tight">
                    BUZZ
                  </span>
                  <span className="mt-2 text-xs sm:text-sm font-semibold tracking-wide opacity-90">
                    TAP TO LOCK IN
                  </span>
                </>
              ) : (
                <>
                  <Lock className="w-10 h-10 mb-2 opacity-75" aria-hidden="true" />
                  <span className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
                    {state.roundStatus === 'waiting' ? 'READY' : 'LOCKED'}
                  </span>
                </>
              )}
            </motion.button>
          </div>
        </div>

        {/* Live Round Standings Strip (only shown when teams have buzzed this round) */}
        <div className="w-full max-w-md min-h-[64px] flex flex-col justify-end">
          {state.buzzes.length > 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                <span>Question {state.currentRound} Order</span>
                <span className="tabular-nums">{state.buzzes.length} buzzed</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {state.buzzes.slice(0, 4).map((b) => (
                  <div
                    key={b.teamId}
                    className={`py-1.5 flex items-center justify-between text-sm ${
                      b.teamId === state.teamId
                        ? 'font-bold text-orange-600 dark:text-orange-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="truncate pr-3">
                      <span className="font-mono mr-2 text-xs opacity-75">#{b.rank}</span>
                      {b.teamName}
                    </span>
                    <span className="font-mono text-xs tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                      {b.rank === 1 ? 'FIRST' : `+${b.deltaMs.toFixed(1)} ms`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-center text-xs text-slate-500 dark:text-slate-500">
              Server timestamp decides first press automatically.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
