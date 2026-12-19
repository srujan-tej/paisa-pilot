/**
 * Offline capture queue (IndexedDB). Only *new* transactions are queued: they carry a
 * client-generated UUID, so replaying them is idempotent (insert … on conflict do nothing).
 * Edits and deletes require a connection, which avoids silently overwriting changes
 * made on another device.
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { TransactionDraft } from '@/types/domain';

export interface QueuedTransaction {
  id: string;
  userId: string;
  draft: TransactionDraft;
  queuedAt: string;
  attempts: number;
  lastError: string | null;
}

let dbp: Promise<IDBPDatabase> | null = null;

function db() {
  if (typeof indexedDB === 'undefined') return null;
  dbp ??= openDB('paisa-pilot-offline', 1, {
    upgrade(d) {
      if (!d.objectStoreNames.contains('queue')) {
        const s = d.createObjectStore('queue', { keyPath: 'id' });
        s.createIndex('userId', 'userId');
      }
    },
  });
  return dbp;
}

export const offlineQueue = {
  available: () => typeof indexedDB !== 'undefined',
  async add(userId: string, draft: TransactionDraft) {
    const d = await db();
    if (!d) throw new Error('Offline storage is not available in this browser.');
    const item: QueuedTransaction = { id: draft.id, userId, draft, queuedAt: new Date().toISOString(), attempts: 0, lastError: null };
    await d.put('queue', item);
    return item;
  },
  async list(userId: string): Promise<QueuedTransaction[]> {
    const d = await db();
    if (!d) return [];
    const all = (await d.getAllFromIndex('queue', 'userId', userId)) as QueuedTransaction[];
    return all.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  },
  async update(item: QueuedTransaction) {
    const d = await db();
    await d?.put('queue', item);
  },
  async remove(id: string) {
    const d = await db();
    await d?.delete('queue', id);
  },
  async count(userId: string) {
    return (await this.list(userId)).length;
  },
};
