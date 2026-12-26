/** What a match needs from a network. The host talks to everyone; everyone else talks to the host. */
export type Msg = { k: string; [key: string]: unknown };
export interface Link {
  readonly isHost: boolean;
  /** To the host (or, on the host, ignored). */
  toHost(msg: Msg): void;
  /** Host only. `latest` marks state where only the newest matters. */
  toAll(msg: Msg, latest?: string): void;
  toOne(id: string, msg: Msg): void;
  onMessage: (from: string, msg: Msg) => void;
  onPeer: (id: string, here: boolean) => void;
  /** Connection to the match itself: 'lost' while retrying, 'back' when it recovers, 'gone' when it is over. */
  onStatus: (s: 'lost' | 'back' | 'gone') => void;
  close(): void;
}
export class LinkError extends Error { constructor(public code: 'no-room' | 'offline' | 'full' | 'taken' | 'unavailable', message: string) { super(message); } }

/** Letters that are hard to mishear or misread across a room. */
const ALPHABET = 'ABCDEFGHJKLMNPRSTUVWXYZ';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => ALPHABET[n % ALPHABET.length]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
export const isMsg = (m: unknown): m is Msg => !!m && typeof m === 'object' && typeof (m as Msg).k === 'string';

export function localLink(): Link {
  return { isHost: true, toHost() {}, toAll() {}, toOne() {}, onMessage() {}, onPeer() {}, onStatus() {}, close() {} };
}
