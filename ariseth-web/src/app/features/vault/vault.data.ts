import {
  LucideCreditCard,
  LucideFileText,
  LucideGlobe,
  type LucideIconInput,
  LucideKeyRound
} from '@lucide/angular';

export type VaultKind = 'login' | 'card' | 'note' | 'api';
export type VaultFilter = VaultKind | 'all' | 'favorite';
export type StrengthLevel = 'weak' | 'medium' | 'strong';

export interface VaultItem {
  id: number;
  name: string;
  kind: VaultKind;
  /** Website / issuer shown under the title. */
  domain: string;
  username: string;
  secret: string;
  /** Minutes since last use (drives the "last used" column + sorting). */
  lastUsedMin: number;
  /** Days since the secret was changed (drives the "older than 1y" stat). */
  changedDaysAgo: number;
  favorite: boolean;
  twoFactor: boolean;
  icon: LucideIconInput;
}

export interface Strength {
  /** 0–4 filled segments. */
  score: number;
  level: StrengthLevel;
}

export const KIND_LABEL: Record<VaultKind, string> = {
  login: 'Login',
  card: 'Card',
  note: 'Note',
  api: 'API key'
};

/** Field labels per item kind (username / secret). */
export const FIELD_LABELS: Record<VaultKind, [string, string]> = {
  login: ['Username', 'Password'],
  card: ['Cardholder', 'Card number'],
  note: ['Title', 'Note'],
  api: ['Account', 'API key']
};

export const KIND_ICON: Record<VaultKind, LucideIconInput> = {
  login: LucideGlobe,
  card: LucideCreditCard,
  note: LucideFileText,
  api: LucideKeyRound
};

/** Heuristic strength: length + character classes. Front-end display only. */
export function strengthOf(secret: string): Strength {
  let classes = 0;
  if (/[a-z]/.test(secret)) classes++;
  if (/[A-Z]/.test(secret)) classes++;
  if (/\d/.test(secret)) classes++;
  if (/[^a-zA-Z0-9]/.test(secret)) classes++;

  let score = 0;
  if (secret.length >= 8) score++;
  if (secret.length >= 12) score++;
  if (secret.length >= 16) score++;
  if (classes >= 3) score++;
  if (secret.length < 8 || classes <= 1) score = Math.min(score, 1);
  score = Math.max(score, secret.length ? 1 : 0);

  const level: StrengthLevel = score >= 4 ? 'strong' : score >= 2 ? 'medium' : 'weak';
  return { score, level };
}

export function lastUsedLabel(min: number): string {
  if (min < 60) return min <= 1 ? 'now' : `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  if (d < 30) return `${Math.floor(d / 7)}w ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

export function generateSecret(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+';
  const values = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(values);
  } else {
    for (let i = 0; i < length; i++) values[i] = Math.floor(Math.random() * 2 ** 32);
  }
  return Array.from(values, v => chars[v % chars.length]).join('');
}

/**
 * Demo seed kept empty on purpose: vault starts blank, and sample
 * high-entropy strings previously here tripped secret scanners (GitGuardian).
 */
export const VAULT_SEED: VaultItem[] = [];
