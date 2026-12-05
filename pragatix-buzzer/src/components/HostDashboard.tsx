import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Sun,
  Trash2,
  Unlock,
  UserPlus,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostGroupDetail, HostGroupSummary } from '../types.ts';
import { playFirstBuzzSound, triggerVibration, unlockAudio } from '../utils/sound.ts';
import { ReconnectingWsClient, type WsConnectionStatus } from '../utils/wsClient.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface HostDashboardProps {
  hostToken: string | null;
  username: string;
  muted: boolean;
  darkMode: boolean;
  onToggleMute: () => void;
  onToggleTheme: () => void;
  onTokenUpdate: (newToken: string) => void;
  onUsernameUpdate: (newUsername: string) => void;
  onLogout: () => void;
}

interface FirstBuzzAlert {
  teamName: string;
  roundNumber: number;
  groupName: string;
}

export function HostDashboard({
  hostToken,
  username,
  muted,
  darkMode,
  onToggleMute,
  onToggleTheme,
  onTokenUpdate,
  onUsernameUpdate,
  onLogout,
}: HostDashboardProps) {
  const [groups, setGroups] = useState<HostGroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const [detail, setDetail] = useState<HostGroupDetail | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');
  const [firstBuzzAlert, setFirstBuzzAlert] = useState<FirstBuzzAlert | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Modals & inline editors
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<number | null>(null);
  const [renameGroupValue, setRenameGroupValue] = useState('');
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState<HostGroupSummary | null>(null);

  const [newTeamName, setNewTeamName] = useState('');
  const [editingTeamId, setEditingTeamId] = useState<number | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamPin, setEditTeamPin] = useState('');

  const [copiedLink, setCopiedLink] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Change account username / password state
  const [accountUsername, setAccountUsername] = useState(username);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showSettingsPassword, setShowSettingsPassword] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  useEffect(() => {
    setAccountUsername(username);
  }, [username]);

  // Mobile view tab ('monitor' | 'history')
  const [activeTab, setActiveTab] = useState<'monitor' | 'history'>('monitor');

  const wsRef = useRef<ReconnectingWsClient | null>(null);
  const selectedGroupIdRef = useRef<number | null>(selectedGroupId);
  selectedGroupIdRef.current = selectedGroupId;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const detailRef = useRef<HostGroupDetail | null>(detail);
  detailRef.current = detail;

  const hostFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('X-Requested-With', 'PragatiX');
      if (hostToken) {
        headers.set('Authorization', `Bearer ${hostToken}`);
      }
      if (init?.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) {
        onLogout();
      }
      return res;
    },
    [hostToken, onLogout]
  );

  // Initial load of groups
  useEffect(() => {
    let active = true;
    hostFetch('/api/host/groups')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { groups?: HostGroupSummary[] } | null) => {
        if (!active || !data?.groups) return;
        setGroups(data.groups);
        if (data.groups.length > 0 && selectedGroupIdRef.current === null) {
          setSelectedGroupId(data.groups[0].id);
        }
      })
      .catch(() => {
        // handled by WS sync
      });
    return () => {
      active = false;
    };
  }, [hostFetch]);

  // WebSocket live sync
  useEffect(() => {
    const client = new ReconnectingWsClient({
      onOpen: () => {
        client.send({
          type: 'auth:host',
          token: hostToken,
          groupId: selectedGroupIdRef.current,
        });
      },
      onMessage: (msg) => {
        if (msg.type === 'auth:error') {
          onLogout();
          return;
        }
        if (msg.type === 'host:groups' && Array.isArray(msg.groups)) {
          const list = msg.groups as HostGroupSummary[];
          setGroups(list);
          if (selectedGroupIdRef.current === null && list.length > 0) {
            setSelectedGroupId(list[0].id);
            client.send({ type: 'host:watch_group', groupId: list[0].id });
          } else if (
            selectedGroupIdRef.current !== null &&
            !list.some((g) => g.id === selectedGroupIdRef.current)
          ) {
            const fallbackId = list[0]?.id ?? null;
            setSelectedGroupId(fallbackId);
            setDetail(null);
            client.send({ type: 'host:watch_group', groupId: fallbackId });
          }
          return;
        }
        if (msg.type === 'host:group_detail' && msg.detail) {
          const nextDetail = msg.detail as HostGroupDetail;
          if (nextDetail.id === selectedGroupIdRef.current) {
            setDetail(nextDetail);
            const eventTag = msg.eventTag as
              | { kind?: string; teamName?: string; roundNumber?: number }
              | null
              | undefined;
            if (eventTag?.kind === 'first_buzz' && eventTag.teamName) {
              playFirstBuzzSound(mutedRef.current);
              triggerVibration([150, 50, 150]);
              setFirstBuzzAlert({
                teamName: eventTag.teamName,
                roundNumber: eventTag.roundNumber ?? nextDetail.currentRound,
                groupName: nextDetail.name,
              });
            } else if (eventTag?.kind === 'round_reset') {
              setFirstBuzzAlert(null);
            }
          }
          return;
        }
        if (msg.type === 'host:group_deleted') {
          setFirstBuzzAlert(null);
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
  }, [hostToken, onLogout]);

  // Watch newly selected group
  useEffect(() => {
    setFirstBuzzAlert(null);
    setEditingTeamId(null);
    if (selectedGroupId === null) {
      setDetail(null);
      return;
    }
    wsRef.current?.send({ type: 'host:watch_group', groupId: selectedGroupId });
    hostFetch(`/api/host/groups/${selectedGroupId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { detail?: HostGroupDetail } | null) => {
        if (data?.detail && data.detail.id === selectedGroupIdRef.current) {
          setDetail(data.detail);
        }
      })
      .catch(() => {
        // WS will deliver state
      });
  }, [selectedGroupId, hostFetch]);

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setErrorBanner(null);
    const res = await hostFetch('/api/host/groups', {
      method: 'POST',
      body: JSON.stringify({ name: newGroupName.trim() }),
    });
    const data = (await res.json()) as { detail?: HostGroupDetail; error?: string };
    if (!res.ok || !data.detail) {
      setErrorBanner(data.error || 'Could not create group.');
      return;
    }
    setNewGroupName('');
    setShowCreateGroup(false);
    setSelectedGroupId(data.detail.id);
    setDetail(data.detail);
  }

  async function handleRenameGroup(groupId: number) {
    const trimmed = renameGroupValue.trim();
    if (!trimmed) {
      setRenamingGroupId(null);
      return;
    }
    const res = await hostFetch(`/api/host/groups/${groupId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: trimmed }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Could not rename group.');
    }
    setRenamingGroupId(null);
  }

  async function handleDeleteGroup(groupId: number) {
    const res = await hostFetch(`/api/host/groups/${groupId}`, {
      method: 'DELETE',
    });
    setConfirmDeleteGroup(null);
    if (!res.ok) {
      setErrorBanner('Could not delete group.');
    }
  }

  async function handleAddTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setErrorBanner(null);
    const res = await hostFetch(`/api/host/groups/${detail.id}/teams`, {
      method: 'POST',
      body: JSON.stringify({ name: newTeamName.trim() }),
    });
    const data = (await res.json()) as { detail?: HostGroupDetail; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Could not add team.');
      return;
    }
    setNewTeamName('');
    if (data.detail) setDetail(data.detail);
  }

  async function handleSaveTeamEdit(teamId: number) {
    if (!detail) return;
    setErrorBanner(null);
    const cleanPin = editTeamPin.replace(/\D/g, '').slice(0, 4);
    const res = await hostFetch(`/api/host/groups/${detail.id}/teams/${teamId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: editTeamName.trim(), pin: cleanPin }),
    });
    const data = (await res.json()) as { detail?: HostGroupDetail; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Could not update team.');
      return;
    }
    setEditingTeamId(null);
    if (data.detail) setDetail(data.detail);
  }

  async function handleRegeneratePin(teamId: number) {
    if (!detail) return;
    setErrorBanner(null);
    const res = await hostFetch(`/api/host/groups/${detail.id}/teams/${teamId}/regenerate-pin`, {
      method: 'POST',
    });
    const data = (await res.json()) as { detail?: HostGroupDetail; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Could not regenerate PIN.');
      return;
    }
    if (data.detail) setDetail(data.detail);
  }

  async function handleRemoveTeam(teamId: number) {
    if (!detail) return;
    setErrorBanner(null);
    const res = await hostFetch(`/api/host/groups/${detail.id}/teams/${teamId}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { detail?: HostGroupDetail; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Could not remove team.');
      return;
    }
    if (data.detail) setDetail(data.detail);
  }

  async function handleRoundAction(action: 'start' | 'lock' | 'unlock' | 'next' | 'hold') {
    unlockAudio();
    if (!detail) return;
    if (action === 'next' || action === 'hold') {
      setFirstBuzzAlert(null);
    }
    if (wsRef.current?.send({ type: 'host:round_action', groupId: detail.id, action })) {
      return;
    }
    await hostFetch(`/api/host/groups/${detail.id}/round/${action}`, {
      method: 'POST',
    });
  }

  async function handleClearHistory() {
    if (!detail) return;
    await hostFetch(`/api/host/groups/${detail.id}/history`, { method: 'DELETE' });
  }

  async function handleCopyJoinLink() {
    if (!detail) return;
    const url = `${window.location.origin}/?group=${detail.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorBanner(`Share this link with teams: ${url}`);
    }
  }

  async function handleUpdateAccount(e: React.FormEvent) {
    e.preventDefault();
    setPwMessage(null);
    const trimmedUser = accountUsername.trim();
    if (trimmedUser.length < 2 || trimmedUser.length > 32) {
      setPwMessage({ kind: 'error', text: 'Account name must be between 2 and 32 characters.' });
      return;
    }
    if (newPassword && newPassword.length < 6) {
      setPwMessage({ kind: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword && newPassword !== confirmNewPassword) {
      setPwMessage({ kind: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPwSaving(true);
    try {
      const res = await hostFetch('/api/auth/update-account', {
        method: 'POST',
        body: JSON.stringify({
          username: trimmedUser,
          currentPassword,
          newPassword,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        username?: string;
        token?: string;
        error?: string;
      };
      if (!res.ok) {
        setPwMessage({ kind: 'error', text: data.error || 'Could not update host account.' });
        setPwSaving(false);
        return;
      }
      if (data.token) {
        onTokenUpdate(data.token);
      }
      if (data.username) {
        onUsernameUpdate(data.username);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwMessage({
        kind: 'ok',
        text: newPassword
          ? 'Host account name and password updated.'
          : 'Host account name updated.',
      });
    } catch {
      setPwMessage({ kind: 'error', text: 'Network error while updating account.' });
    } finally {
      setPwSaving(false);
    }
  }

  const firstBuzz = detail?.buzzes[0] ?? null;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 dark:bg-[#070D1F] text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1226]/95 backdrop-blur-md flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo size="sm" />
          <span className="font-display font-bold text-lg tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            PragatiX Buzzer
          </span>
        </div>

        <div className="hidden md:flex items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <span>Host: {username}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {groups.length} {groups.length === 1 ? 'group' : 'groups'}
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={`flex items-center gap-1.5 font-medium ${
              wsStatus === 'connected'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {wsStatus === 'connected' ? (
              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {wsStatus === 'connected' ? 'Live Sync' : 'Reconnecting'}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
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
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            aria-label="Host settings"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] px-3 sm:px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex flex-col lg:flex-row gap-6 p-4 sm:p-6">
        {/* Groups Sidebar (Desktop) / Horizontal Selector (Mobile) */}
        <aside className="w-full lg:w-72 shrink-0 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              Competitions / Venues
            </h2>
            <button
              type="button"
              onClick={() => setShowCreateGroup((prev) => !prev)}
              aria-label="Create new group"
              className="min-h-[40px] px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Group</span>
            </button>
          </div>

          {showCreateGroup && (
            <form
              onSubmit={handleCreateGroup}
              className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2.5"
            >
              <input
                type="text"
                placeholder={`Group ${groups.length + 1}`}
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                autoFocus
                className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 min-h-[40px] rounded-xl bg-[#0B246B] dark:bg-orange-500 text-white text-sm font-semibold"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateGroup(false)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {groups.length === 0 ? (
            <div className="p-5 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-sm text-slate-500 dark:text-slate-400">
              No groups yet. Click &ldquo;New Group&rdquo; to start a competition.
            </div>
          ) : (
            <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
              {groups.map((g) => {
                const isSelected = selectedGroupId === g.id;
                const isRenaming = renamingGroupId === g.id;

                return (
                  <div
                    key={g.id}
                    className={`min-w-[220px] lg:min-w-0 rounded-2xl border transition-colors ${
                      isSelected
                        ? 'bg-[#0B246B] dark:bg-orange-500/15 border-[#0B246B] dark:border-orange-500 text-white dark:text-white'
                        : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {isRenaming ? (
                      <div className="p-3 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameGroupValue}
                          onChange={(e) => setRenameGroupValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleRenameGroup(g.id);
                            if (e.key === 'Escape') setRenamingGroupId(null);
                          }}
                          autoFocus
                          className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm border border-slate-300 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameGroup(g.id)}
                          aria-label="Save group name"
                          className="min-w-[36px] min-h-[36px] rounded-lg bg-emerald-600 text-white flex items-center justify-center"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="p-3.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedGroupId(g.id)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="font-semibold truncate">{g.name}</div>
                          <div
                            className={`mt-0.5 text-xs tabular-nums truncate ${
                              isSelected
                                ? 'text-blue-100 dark:text-orange-200/80'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Q{g.currentRound} · {g.connectedCount}/{g.teamCount} live ·{' '}
                            {g.roundStatus === 'open'
                              ? 'Open'
                              : g.roundStatus === 'waiting'
                              ? 'Waiting'
                              : 'Locked'}
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingGroupId(g.id);
                              setRenameGroupValue(g.name);
                            }}
                            aria-label={`Rename ${g.name}`}
                            className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                              isSelected
                                ? 'text-white/80 hover:bg-white/10'
                                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGroup(g)}
                            aria-label={`Delete ${g.name}`}
                            className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                              isSelected
                                ? 'text-white/80 hover:bg-red-500/30'
                                : 'text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40'
                            }`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Group Live Monitor */}
        <main className="flex-1 min-w-0 space-y-5">
          {errorBanner && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 flex items-center justify-between gap-3 text-sm text-red-700 dark:text-red-300"
            >
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Dismiss error"
                className="p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!detail ? (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-10 text-center">
              <p className="text-slate-500 dark:text-slate-400">
                Select or create a competition group to open the live buzzer monitor.
              </p>
            </div>
          ) : (
            <>
              {/* Group Header & Mode Tabs */}
              <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>Question {detail.currentRound}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          detail.roundStatus === 'open'
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : detail.roundStatus === 'waiting'
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-400 font-semibold'
                        }
                      >
                        {detail.roundStatus === 'open'
                          ? 'Buzzers Open'
                          : detail.roundStatus === 'waiting'
                          ? 'Waiting for Host'
                          : 'Buzzers Locked'}
                      </span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-slate-900 dark:text-white mt-0.5">
                      {detail.name}
                    </h1>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyJoinLink()}
                      className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-500" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>Copy Team Link</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => setActiveTab('monitor')}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                          activeTab === 'monitor'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Live Monitor
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('history')}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                          activeTab === 'history'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>History ({detail.history.length})</span>
                      </button>
                    </div>
                  </div>
                </div>

                {activeTab === 'monitor' && (
                  <>
                    {/* Primary Host Round Controls */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                      {detail.roundStatus === 'waiting' ? (
                        <button
                          type="button"
                          onClick={() => void handleRoundAction('start')}
                          className="flex-1 min-h-[56px] px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white font-display font-bold text-lg flex items-center justify-center gap-2.5 shadow-sm transition-all whitespace-nowrap"
                        >
                          <Play className="w-5 h-5 fill-current" aria-hidden="true" />
                          <span>Start Round (Open Buzzers)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleRoundAction('next')}
                          className="flex-1 min-h-[56px] px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white font-display font-bold text-lg flex items-center justify-center gap-2.5 shadow-sm transition-all whitespace-nowrap"
                        >
                          <RotateCcw className="w-5 h-5" aria-hidden="true" />
                          <span>Reset / Next Question (Q{detail.currentRound + 1})</span>
                        </button>
                      )}

                      <div className="flex items-center gap-2">
                        {detail.roundStatus === 'open' ? (
                          <button
                            type="button"
                            onClick={() => void handleRoundAction('lock')}
                            className="flex-1 sm:flex-none min-h-[56px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                          >
                            <Lock className="w-4 h-4" aria-hidden="true" />
                            <span>Lock Buzzers</span>
                          </button>
                        ) : detail.roundStatus === 'locked' ? (
                          <button
                            type="button"
                            onClick={() => void handleRoundAction('unlock')}
                            className="flex-1 sm:flex-none min-h-[56px] px-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                          >
                            <Unlock className="w-4 h-4" aria-hidden="true" />
                            <span>Unlock Buzzers</span>
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => void handleRoundAction('hold')}
                          title="Advance to next question and hold buzzers locked until you press Start Round"
                          className="flex-1 sm:flex-none min-h-[56px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                        >
                          <Pause className="w-4 h-4" aria-hidden="true" />
                          <span>Reset &amp; Hold</span>
                        </button>
                      </div>
                    </div>

                    {/* Inline First-Buzz Winner Banner + Ranked Order */}
                    {firstBuzz ? (
                      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 dark:bg-emerald-500/10 p-4 sm:p-5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              Question {detail.currentRound} · First Press Winner
                            </div>
                            <div className="text-2xl sm:text-3xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">
                              {firstBuzz.teamName} BUZZED FIRST!
                            </div>
                          </div>
                          <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            #1 · 0.0 ms
                          </span>
                        </div>

                        {detail.buzzes.length > 1 && (
                          <div className="pt-3 border-t border-emerald-500/20 space-y-1.5">
                            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              Full Buzz Order
                            </div>
                            <div className="divide-y divide-emerald-500/15">
                              {detail.buzzes.map((b) => (
                                <div
                                  key={b.teamId}
                                  className="py-2 flex items-center justify-between text-sm"
                                >
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    <span className="font-mono text-xs mr-2.5 text-slate-500 dark:text-slate-400">
                                      #{b.rank}
                                    </span>
                                    {b.teamName}
                                  </span>
                                  <span className="font-mono text-xs font-bold tabular-nums text-slate-700 dark:text-slate-300">
                                    {b.rank === 1 ? 'FIRST' : `+${b.deltaMs.toFixed(1)} ms`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-4 py-4 text-sm text-slate-600 dark:text-slate-400 flex items-center justify-between">
                        <span>
                          {detail.roundStatus === 'open'
                            ? 'Buzzers are open — waiting for the first team to press.'
                            : detail.roundStatus === 'waiting'
                            ? 'Press "Start Round" when ready for teams to buzz.'
                            : 'Buzzers are locked.'}
                        </span>
                        <span className="font-mono text-xs tabular-nums">0 buzzes</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {activeTab === 'monitor' ? (
                /* Teams & PIN Management Card */
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                        Teams &amp; Join PINs
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        4-digit PINs are visible only on this host screen. Teams enter their Group + PIN.
                      </p>
                    </div>

                    <form onSubmit={handleAddTeam} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder={`Team ${detail.teams.length + 1}`}
                        value={newTeamName}
                        onChange={(e) => setNewTeamName(e.target.value)}
                        className="h-11 w-40 sm:w-48 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 rounded-xl bg-[#0B246B] hover:bg-[#13328A] dark:bg-orange-500 dark:hover:bg-orange-600 text-white text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        <span>Add Team</span>
                      </button>
                    </form>
                  </div>

                  {detail.teams.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      No teams in {detail.name} yet. Add your first team above.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.teams.map((team) => {
                        const isEditing = editingTeamId === team.id;
                        const buzzed = team.buzzRank !== null;

                        let statusText = 'Not joined';
                        let statusClass = 'text-slate-500 dark:text-slate-400';
                        if (buzzed) {
                          statusText =
                            team.buzzRank === 1
                              ? 'Buzzed #1 (First)'
                              : `Buzzed #${team.buzzRank} (+${team.deltaMs?.toFixed(1)} ms)`;
                          statusClass =
                            team.buzzRank === 1
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-orange-600 dark:text-orange-400 font-semibold';
                        } else if (team.connected) {
                          statusText = 'Connected';
                          statusClass = 'text-emerald-600 dark:text-emerald-400 font-medium';
                        }

                        return (
                          <div
                            key={team.id}
                            className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            {isEditing ? (
                              <div className="flex-1 flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={editTeamName}
                                  onChange={(e) => setEditTeamName(e.target.value)}
                                  aria-label="Edit team name"
                                  className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white"
                                />
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs text-slate-500">PIN:</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={4}
                                    value={editTeamPin}
                                    onChange={(e) =>
                                      setEditTeamPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                                    }
                                    aria-label="Edit 4-digit PIN"
                                    className="h-10 w-24 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-center text-slate-900 dark:text-white"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveTeamEdit(team.id)}
                                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTeamId(null)}
                                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="min-w-0">
                                  <div className="font-semibold text-base text-slate-900 dark:text-white truncate">
                                    {team.name}
                                  </div>
                                  <div className={`text-xs mt-0.5 tabular-nums ${statusClass}`}>
                                    {statusText}
                                  </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                                    <KeyRound
                                      className="w-3.5 h-3.5 text-slate-400"
                                      aria-hidden="true"
                                    />
                                    <span className="text-xs text-slate-500 dark:text-slate-400">
                                      PIN
                                    </span>
                                    <span className="font-mono text-sm font-bold tracking-wider text-slate-900 dark:text-white">
                                      {team.pin}
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTeamId(team.id);
                                      setEditTeamName(team.name);
                                      setEditTeamPin(team.pin);
                                    }}
                                    title="Edit team name or PIN"
                                    aria-label={`Edit ${team.name} name or PIN`}
                                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleRegeneratePin(team.id)}
                                    title="Regenerate 4-digit PIN"
                                    aria-label={`Regenerate PIN for ${team.name}`}
                                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-orange-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                  >
                                    <RefreshCw className="w-4 h-4" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveTeam(team.id)}
                                    title="Remove team"
                                    aria-label={`Remove ${team.name}`}
                                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                /* Round History Log */
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                        Round History Log
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        First buzzer recorded for each question in {detail.name}.
                      </p>
                    </div>
                    {detail.history.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleClearHistory()}
                        className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Clear Log
                      </button>
                    )}
                  </div>

                  {detail.history.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      No completed rounds recorded yet for this group.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.history.map((item) => (
                        <div
                          key={item.id}
                          className="py-3 flex items-center justify-between gap-4 text-sm"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-xs font-bold text-orange-600 dark:text-orange-400 mr-3">
                              Q{item.roundNumber}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {item.winnerTeamName}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {item.totalBuzzes} {item.totalBuzzes === 1 ? 'buzz' : 'buzzes'} ·{' '}
                            {new Date(item.recordedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Full-Screen First-Buzz Highlight Overlay */}
      <AnimatePresence>
        {firstBuzzAlert && detail && (
          <motion.div
            key="first-buzz-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-[#070D1F]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-2xl rounded-3xl bg-gradient-to-b from-emerald-600 to-emerald-700 border-4 border-emerald-400/60 p-8 sm:p-12 text-white shadow-2xl space-y-6"
            >
              <div className="text-sm font-mono font-bold tracking-wider uppercase opacity-90">
                {firstBuzzAlert.groupName} · Question {firstBuzzAlert.roundNumber}
              </div>

              <h2 className="text-4xl sm:text-6xl font-display font-extrabold tracking-tight text-balance">
                {firstBuzzAlert.teamName.toUpperCase()} BUZZED FIRST!
              </h2>

              {detail.buzzes.length > 1 && (
                <div className="rounded-2xl bg-black/25 p-4 text-left space-y-1.5 max-h-48 overflow-y-auto">
                  {detail.buzzes.map((b) => (
                    <div
                      key={b.teamId}
                      className="flex items-center justify-between text-sm py-1 border-b border-white/10 last:border-b-0"
                    >
                      <span className="font-semibold">
                        <span className="font-mono mr-2 opacity-80">#{b.rank}</span>
                        {b.teamName}
                      </span>
                      <span className="font-mono text-xs tabular-nums">
                        {b.rank === 1 ? 'FIRST' : `+${b.deltaMs.toFixed(1)} ms`}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleRoundAction('next')}
                  className="min-h-[54px] px-7 rounded-2xl bg-white text-emerald-900 hover:bg-emerald-50 font-display font-bold text-base flex items-center justify-center gap-2 whitespace-nowrap shadow-lg"
                >
                  <RotateCcw className="w-5 h-5" aria-hidden="true" />
                  <span>Reset / Next Question</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFirstBuzzAlert(null)}
                  className="min-h-[54px] px-6 rounded-2xl bg-black/25 hover:bg-black/35 text-white font-semibold text-base whitespace-nowrap"
                >
                  View Monitor
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Group Confirmation Modal */}
      <AnimatePresence>
        {confirmDeleteGroup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
                <AlertTriangle className="w-6 h-6 shrink-0" aria-hidden="true" />
                <h3 className="text-lg font-display font-bold">Delete {confirmDeleteGroup.name}?</h3>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                This permanently removes the group, its teams, PINs, and round history. Connected phones in this group will be disconnected.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteGroup(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteGroup(confirmDeleteGroup.id)}
                  className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
                >
                  Delete Group
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Host Settings Modal (Change Password + Multi-Phone Info) */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 space-y-6 max-h-[90dvh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                  Host Settings
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(false);
                    setPwMessage(null);
                  }}
                  aria-label="Close settings"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleUpdateAccount} className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Account Name &amp; Password
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowSettingsPassword((prev) => !prev)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1"
                  >
                    {showSettingsPassword ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Hide</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Show</span>
                      </>
                    )}
                  </button>
                </div>

                {pwMessage && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                      pwMessage.kind === 'error'
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/50'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50'
                    }`}
                  >
                    {pwMessage.text}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="settings-host-username"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Host Account Name
                  </label>
                  <input
                    id="settings-host-username"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    placeholder="Host username"
                    value={accountUsername}
                    onChange={(e) => setAccountUsername(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="settings-current-password"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Current Password (required)
                  </label>
                  <input
                    id="settings-current-password"
                    type={showSettingsPassword ? 'text' : 'password'}
                    required
                    placeholder="Enter current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="settings-new-password"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    New Password (leave blank to keep current)
                  </label>
                  <input
                    id="settings-new-password"
                    type={showSettingsPassword ? 'text' : 'password'}
                    placeholder="New password (min 6 characters)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>

                {newPassword.length > 0 && (
                  <input
                    type={showSettingsPassword ? 'text' : 'password'}
                    required
                    placeholder="Confirm new password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                )}

                <button
                  type="submit"
                  disabled={pwSaving}
                  className="w-full min-h-[44px] rounded-xl bg-[#0B246B] dark:bg-orange-500 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {pwSaving ? 'Saving...' : 'Save Account Changes'}
                </button>
              </form>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Joining on Multiple Phones
                </h3>
                <p>
                  Share your app URL with teams:{' '}
                  <span className="font-mono text-slate-900 dark:text-slate-200 break-all">
                    {typeof window !== 'undefined' ? window.location.origin : ''}
                  </span>
                </p>
                <p>
                  Teams pick their Group and enter their 4-digit PIN. See README.md for step-by-step free hosting (Render / Railway) and local Wi-Fi instructions.
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
