import { Moon, ShieldCheck, Sun, Users, Volume2, VolumeX } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { BrandLogo } from './components/BrandLogo.tsx';
import { HostAuthView } from './components/HostAuthView.tsx';
import { HostDashboard } from './components/HostDashboard.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { TeamBuzzerView } from './components/TeamBuzzerView.tsx';
import { TeamLoginView } from './components/TeamLoginView.tsx';
import type { AuthStatusResponse, TeamStateView } from './types.ts';
import { isMutedPreference, playClickSound, setMutedPreference, unlockAudio } from './utils/sound.ts';

const TEAM_TOKEN_STORAGE_KEY = 'pragatix_team_token';

type ActiveMode = 'team' | 'host';

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [mode, setMode] = useState<ActiveMode>('team');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pragatix_theme');
      if (saved === 'light') return false;
      return true;
    } catch {
      return true;
    }
  });
  const [muted, setMuted] = useState<boolean>(() => isMutedPreference());

  // Team persistent session state
  const [teamToken, setTeamToken] = useState<string | null>(null);
  const [teamState, setTeamState] = useState<TeamStateView | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [checkingTeamSession, setCheckingTeamSession] = useState(true);

  // Host session state (token held strictly in React memory; cookie handles refresh)
  const [hostExists, setHostExists] = useState<boolean>(true);
  const [hostAuthenticated, setHostAuthenticated] = useState<boolean>(false);
  const [hostUsername, setHostUsername] = useState<string | null>(null);
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [checkingHostStatus, setCheckingHostStatus] = useState(true);

  // Optional ?group=<id> preselect
  const [initialGroupId] = useState<number | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('group');
      if (raw && /^\d+$/.test(raw)) return Number(raw);
    } catch {
      // ignore
    }
    return null;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('pragatix_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Restore saved team session across page refresh
  useEffect(() => {
    let savedToken: string | null = null;
    try {
      savedToken = localStorage.getItem(TEAM_TOKEN_STORAGE_KEY);
    } catch {
      savedToken = null;
    }

    if (!savedToken) {
      setCheckingTeamSession(false);
      return;
    }

    fetch('/api/team/session', {
      headers: { Authorization: `Bearer ${savedToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { state?: TeamStateView } | null) => {
        if (data?.state) {
          setTeamToken(savedToken);
          setTeamState(data.state);
        } else {
          try {
            localStorage.removeItem(TEAM_TOKEN_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
        setCheckingTeamSession(false);
      })
      .catch(() => {
        setCheckingTeamSession(false);
      });
  }, []);

  // Check host setup / cookie session status
  const refreshHostStatus = useCallback(() => {
    setCheckingHostStatus(true);
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data: AuthStatusResponse) => {
        setHostExists(data.hostExists);
        setHostAuthenticated(data.authenticated);
        setHostUsername(data.username);
        setCheckingHostStatus(false);
      })
      .catch(() => {
        setCheckingHostStatus(false);
      });
  }, []);

  useEffect(() => {
    refreshHostStatus();
  }, [refreshHostStatus]);

  const handleToggleMute = useCallback(() => {
    unlockAudio();
    setMuted((prev) => {
      const next = !prev;
      setMutedPreference(next);
      return next;
    });
  }, []);

  const handleGlobalClickSound = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (showSplash) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest('button, [role="button"], a');
      if (!interactive) return;
      if (interactive.getAttribute('data-no-click-sound') === 'true') return;
      if ((interactive as HTMLButtonElement).disabled) return;
      unlockAudio();
      playClickSound(muted);
    },
    [muted, showSplash]
  );

  const handleTeamLoginSuccess = useCallback((token: string, state: TeamStateView) => {
    try {
      localStorage.setItem(TEAM_TOKEN_STORAGE_KEY, token);
    } catch {
      // ignore
    }
    setKickedReason(null);
    setTeamToken(token);
    setTeamState(state);
  }, []);

  const handleTeamLeave = useCallback(
    (reason?: string) => {
      const tokenToRevoke = teamToken;
      try {
        localStorage.removeItem(TEAM_TOKEN_STORAGE_KEY);
      } catch {
        // ignore
      }
      setTeamToken(null);
      setTeamState(null);
      if (reason) {
        setKickedReason(reason);
      }
      if (tokenToRevoke && !reason) {
        void fetch('/api/team/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        });
      }
    },
    [teamToken]
  );

  const handleHostAuthenticated = useCallback((token: string, username: string) => {
    setHostToken(token);
    setHostUsername(username);
    setHostExists(true);
    setHostAuthenticated(true);
  }, []);

  const handleHostLogout = useCallback(() => {
    const headers: Record<string, string> = { 'X-Requested-With': 'PragatiX' };
    if (hostToken) headers.Authorization = `Bearer ${hostToken}`;
    void fetch('/api/auth/logout', { method: 'POST', headers });
    setHostToken(null);
    setHostAuthenticated(false);
    setHostUsername(null);
    refreshHostStatus();
  }, [hostToken, refreshHostStatus]);

  // If Team is logged in, show full-screen mobile-first Team Buzzer immediately
  if (teamToken && teamState) {
    return (
      <div onClickCapture={handleGlobalClickSound}>
        <SplashScreen visible={showSplash} muted={muted} onFinish={() => setShowSplash(false)} />
        <TeamBuzzerView
          teamToken={teamToken}
          initialState={teamState}
          muted={muted}
          onToggleMute={handleToggleMute}
          onLeave={handleTeamLeave}
        />
      </div>
    );
  }

  // If Host is authenticated and in Host mode, show Host Dashboard
  if (mode === 'host' && hostAuthenticated && hostUsername) {
    return (
      <div onClickCapture={handleGlobalClickSound}>
        <SplashScreen visible={showSplash} muted={muted} onFinish={() => setShowSplash(false)} />
        <HostDashboard
          hostToken={hostToken}
          username={hostUsername}
          muted={muted}
          darkMode={darkMode}
          onToggleMute={handleToggleMute}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onTokenUpdate={(t) => setHostToken(t)}
          onUsernameUpdate={(name) => setHostUsername(name)}
          onLogout={handleHostLogout}
        />
      </div>
    );
  }

  return (
    <div onClickCapture={handleGlobalClickSound}>
      <SplashScreen visible={showSplash} muted={muted} onFinish={() => setShowSplash(false)} />
      <div className="relative min-h-[100dvh] flex flex-col overflow-hidden bg-slate-50 dark:bg-[#070D1F] text-slate-900 dark:text-slate-100">
        {/* Subtle Ambient PragatiX Wave Glow on Entry */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 overflow-hidden"
        >
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[780px] h-[380px] rounded-full bg-orange-500/10 dark:bg-orange-500/10 blur-3xl" />
          <svg
            viewBox="0 0 1440 220"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-full h-32 text-[#0B246B]/5 dark:text-blue-500/10"
          >
            <path
              fill="currentColor"
              d="M0,160L80,144C160,128,320,96,480,106.7C640,117,800,171,960,181.3C1120,192,1280,160,1360,144L1440,128L1440,220L0,220Z"
            />
          </svg>
        </div>

        {/* Clean Top Navigation Bar (Brand + Audio/Theme Controls) */}
        <header className="relative z-10 h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0B1226]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="sm" />
            <span className="font-display font-bold text-lg tracking-tight text-slate-900 dark:text-white truncate">
              PragatiX Buzzer
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
            >
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
            >
              {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {/* Centered Responsive Entry Portal */}
        <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-10">
          <div className="w-full max-w-md mx-auto space-y-4">
            {/* Two Separate Role Boxes Above the Form */}
            <div className="grid grid-cols-2 gap-3" role="tablist" aria-label="Select role">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'team'}
                onClick={() => setMode('team')}
                className={`min-h-[54px] px-4 py-3 rounded-2xl border font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                  mode === 'team'
                    ? 'bg-[#0B246B] dark:bg-orange-500 border-[#0B246B] dark:border-orange-500 text-white shadow-sm'
                    : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Team Join</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'host'}
                onClick={() => {
                  setMode('host');
                  refreshHostStatus();
                }}
                className={`min-h-[54px] px-4 py-3 rounded-2xl border font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                  mode === 'host'
                    ? 'bg-[#0B246B] dark:bg-orange-500 border-[#0B246B] dark:border-orange-500 text-white shadow-sm'
                    : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Host Login</span>
              </button>
            </div>

            {checkingTeamSession || (mode === 'host' && checkingHostStatus) ? (
              <div className="w-full h-80 rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
            ) : (
              <motion.div
                key={mode}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="w-full"
              >
                {mode === 'team' ? (
                  <TeamLoginView
                    initialGroupId={initialGroupId}
                    kickedReason={kickedReason}
                    onSuccess={handleTeamLoginSuccess}
                  />
                ) : (
                  <HostAuthView
                    hostExists={hostExists}
                    onAuthenticated={handleHostAuthenticated}
                  />
                )}
              </motion.div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
