import {
  LucideCode,
  LucideCreditCard,
  LucideFileText,
  LucideGlobe,
  type LucideIconInput,
  LucideKeyRound,
  LucideLock,
  LucideMail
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

/** In-memory demo data (no backend / no real encryption yet). */
export const VAULT_SEED: VaultItem[] = [
  { id: 1, name: 'GitHub', kind: 'login', domain: 'github.com', username: 'fikv', secret: 'Gh!7xQm#2pLw9vRt$kZ4', lastUsedMin: 120, changedDaysAgo: 40, favorite: true, twoFactor: true, icon: LucideCode },
  { id: 2, name: 'Gmail', kind: 'login', domain: 'mail.google.com', username: 'fikv@gmail.com', secret: 'Mx#82kLq!vT0zPa9Wn', lastUsedMin: 25, changedDaysAgo: 120, favorite: true, twoFactor: true, icon: LucideMail },
  { id: 3, name: 'Penpot', kind: 'login', domain: 'design.penpot.app', username: 'admin', secret: 'penpot2024!', lastUsedMin: 1500, changedDaysAgo: 400, favorite: false, twoFactor: false, icon: LucideGlobe },
  { id: 4, name: 'Revolut', kind: 'card', domain: 'revolut.com', username: 'FIKV', secret: '5355 2840 1934 7712', lastUsedMin: 4400, changedDaysAgo: 200, favorite: false, twoFactor: true, icon: LucideCreditCard },
  { id: 5, name: 'OpenWeather API', kind: 'api', domain: 'openweathermap.org', username: '', secret: 'owm1234', lastUsedMin: 20200, changedDaysAgo: 500, favorite: false, twoFactor: false, icon: LucideKeyRound },
  { id: 6, name: 'Router admin', kind: 'login', domain: '192.168.0.1', username: 'admin', secret: 'admin123', lastUsedMin: 216000, changedDaysAgo: 900, favorite: false, twoFactor: false, icon: LucideLock },
  { id: 7, name: 'Allegro', kind: 'login', domain: 'allegro.pl', username: 'fikv', secret: 'penpot2024!', lastUsedMin: 8600, changedDaysAgo: 420, favorite: false, twoFactor: false, icon: LucideGlobe },
  { id: 8, name: 'mBank Visa', kind: 'card', domain: 'mbank.pl', username: 'FIKV', secret: '4111 9302 5521 0087', lastUsedMin: 2900, changedDaysAgo: 300, favorite: true, twoFactor: true, icon: LucideCreditCard },
  { id: 9, name: 'Wi-Fi recovery codes', kind: 'note', domain: 'Home network', username: 'Recovery', secret: 'K7Q2-PL9X-MM4D-WZ81 · 3RTA-77LK-B0QE-H2NC', lastUsedMin: 64000, changedDaysAgo: 600, favorite: false, twoFactor: false, icon: LucideFileText },
  { id: 10, name: 'Discord', kind: 'login', domain: 'discord.com', username: 'fikv', secret: 'disc0rd', lastUsedMin: 300, changedDaysAgo: 30, favorite: false, twoFactor: false, icon: LucideGlobe },
  { id: 11, name: 'Steam', kind: 'login', domain: 'store.steampowered.com', username: 'fikv_', secret: 'St3am&Gam3s!2025xx', lastUsedMin: 1000, changedDaysAgo: 370, favorite: false, twoFactor: true, icon: LucideGlobe },
  { id: 12, name: 'Backend .env', kind: 'note', domain: 'ariseth-api', username: 'Secrets', secret: 'JWT_SECRET=9f2c7a1e5b8d43f0aa61c2e7d94b8f13', lastUsedMin: 2000, changedDaysAgo: 60, favorite: false, twoFactor: false, icon: LucideFileText },
  { id: 13, name: 'Penpot API', kind: 'api', domain: 'penpot.app', username: 'fikv', secret: 'pp_live_8Hq2Lz7Wm4Xr9Tb1Ka6Nd3Vc', lastUsedMin: 180, changedDaysAgo: 10, favorite: false, twoFactor: false, icon: LucideKeyRound }
];
