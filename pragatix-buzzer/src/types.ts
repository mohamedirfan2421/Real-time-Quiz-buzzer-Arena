export type RoundStatus = 'waiting' | 'open' | 'locked';

export interface BuzzEntry {
  teamId: number;
  teamName: string;
  rank: number;
  deltaMs: number;
  serverTimestamp: number;
}

export interface RoundHistoryEntry {
  id: number;
  groupId: number;
  roundNumber: number;
  winnerTeamId: number | null;
  winnerTeamName: string;
  totalBuzzes: number;
  recordedAt: number;
}

export interface PublicGroup {
  id: number;
  name: string;
  teamCount: number;
  currentRound: number;
  roundStatus: RoundStatus;
}

export interface HostGroupSummary extends PublicGroup {
  connectedCount: number;
  buzzedCount: number;
  firstWinnerName: string | null;
}

export interface HostTeamView {
  id: number;
  groupId: number;
  name: string;
  pin: string;
  connected: boolean;
  buzzRank: number | null;
  deltaMs: number | null;
}

export interface HostGroupDetail {
  id: number;
  name: string;
  roundStatus: RoundStatus;
  currentRound: number;
  teams: HostTeamView[];
  buzzes: BuzzEntry[];
  history: RoundHistoryEntry[];
}

export interface TeamStateView {
  groupId: number;
  groupName: string;
  teamId: number;
  teamName: string;
  roundStatus: RoundStatus;
  currentRound: number;
  myBuzzRank: number | null;
  myDeltaMs: number | null;
  firstBuzzTeamName: string | null;
  firstBuzzTeamId: number | null;
  totalBuzzes: number;
  buzzes: BuzzEntry[];
}

export interface AuthStatusResponse {
  hostExists: boolean;
  authenticated: boolean;
  username: string | null;
}
