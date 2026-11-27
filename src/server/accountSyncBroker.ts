import type { IncomingMessage, ServerResponse } from 'http';

export interface AccountSyncCommitEvent {
  accountId: string;
  revision: number;
  updatedAt: string;
  originDeviceId?: string;
  collections: string[];
}

export interface SessionRevokedEvent {
  accountId: string;
  targetDeviceId?: string;
  reason: string;
  revokedAt: string;
}

interface AccountSyncSubscriber {
  id: string;
  accountId: string;
  deviceId?: string;
  res: ServerResponse;
  heartbeatTimer: ReturnType<typeof setInterval>;
}

const MAX_JOURNAL_ENTRIES_PER_ACCOUNT = 100;
const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_SUBSCRIBERS_PER_ACCOUNT = 12;
const MAX_TOTAL_SUBSCRIBERS = 200;

/**
 * In-process pub/sub broker pushing real-time SSE invalidations and session
 * revocation notifications across all active devices sharing one canonical accountId.
 */
export class AccountSyncBroker {
  private readonly subscribersByAccount = new Map<string, Set<AccountSyncSubscriber>>();
  private readonly journalByAccount = new Map<string, AccountSyncCommitEvent[]>();
  private subscriberSeq = 0;

  private sendSseFrame(
    res: ServerResponse,
    eventName: string,
    payload: unknown,
    eventId?: string | number
  ): boolean {
    try {
      if ((res as any).writableEnded || (res as any).destroyed) {
        return false;
      }
      const chunks: string[] = [];
      if (eventId !== undefined && eventId !== null) {
        chunks.push(`id: ${eventId}`);
      }
      chunks.push(`event: ${eventName}`);
      chunks.push(`data: ${JSON.stringify(payload)}`);
      chunks.push('');
      chunks.push('');
      res.write(chunks.join('\n'));
      return true;
    } catch {
      return false;
    }
  }

  public getActiveSubscriberCount(accountId: string): number {
    return this.subscribersByAccount.get(accountId)?.size ?? 0;
  }

  public clearAccountJournal(accountId: string): void {
    this.journalByAccount.delete(accountId);
  }

  public getJournalSince(accountId: string, sinceRevision: number): {
    hasUpdates: boolean;
    changedCollections: string[];
    latestRevision: number;
    events: AccountSyncCommitEvent[];
  } {
    const entries = this.journalByAccount.get(accountId) || [];
    const newer = entries.filter((e) => e.revision > sinceRevision);
    const collections = Array.from(new Set(newer.flatMap((e) => e.collections)));
    const latestRevision = entries.length > 0 ? entries[entries.length - 1].revision : sinceRevision;

    return {
      hasUpdates: newer.length > 0,
      changedCollections: collections,
      latestRevision,
      events: newer
    };
  }

  public publishAccountChange(event: {
    accountId: string;
    revision: number;
    updatedAt: string;
    deviceId?: string;
    touchedCollections: string[];
  }): void {
    const commit: AccountSyncCommitEvent = {
      accountId: event.accountId,
      revision: event.revision,
      updatedAt: event.updatedAt,
      originDeviceId: event.deviceId,
      collections: Array.isArray(event.touchedCollections) ? [...event.touchedCollections] : []
    };

    const journal = this.journalByAccount.get(event.accountId) || [];
    journal.push(commit);
    if (journal.length > MAX_JOURNAL_ENTRIES_PER_ACCOUNT) {
      journal.splice(0, journal.length - MAX_JOURNAL_ENTRIES_PER_ACCOUNT);
    }
    this.journalByAccount.set(event.accountId, journal);

    const subs = this.subscribersByAccount.get(event.accountId);
    if (!subs || subs.size === 0) return;

    for (const sub of Array.from(subs)) {
      const ok = this.sendSseFrame(sub.res, 'account_sync', commit, commit.revision);
      if (!ok) {
        this.removeSubscriber(sub);
      }
    }
  }

  public publishSessionRevoked(params: {
    accountId: string;
    targetDeviceId?: string;
    exceptDeviceId?: string;
    reason?: string;
  }): void {
    const subs = this.subscribersByAccount.get(params.accountId);
    if (!subs || subs.size === 0) return;

    const payload: SessionRevokedEvent = {
      accountId: params.accountId,
      targetDeviceId: params.targetDeviceId,
      reason: params.reason || 'session_revoked',
      revokedAt: new Date().toISOString()
    };

    for (const sub of Array.from(subs)) {
      if (params.exceptDeviceId && sub.deviceId === params.exceptDeviceId) {
        continue;
      }
      if (params.targetDeviceId && sub.deviceId && sub.deviceId !== params.targetDeviceId) {
        continue;
      }
      this.sendSseFrame(sub.res, 'session_revoked', payload);
      this.removeSubscriber(sub);
      try {
        sub.res.end();
      } catch {}
    }
  }

  private removeSubscriber(sub: AccountSyncSubscriber): void {
    clearInterval(sub.heartbeatTimer);
    const set = this.subscribersByAccount.get(sub.accountId);
    if (!set) return;
    set.delete(sub);
    if (set.size === 0) {
      this.subscribersByAccount.delete(sub.accountId);
    }
  }

  public subscribe(
    req: IncomingMessage,
    res: ServerResponse,
    options: {
      accountId: string;
      deviceId?: string;
      sinceRevision?: number;
      currentRevision: number;
      currentUpdatedAt: string;
    }
  ): () => void {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    const isHttp2 =
      Number((req as any)?.httpVersionMajor) >= 2 ||
      String((req as any)?.httpVersion || '').startsWith('2');
    if (!isHttp2) {
      res.setHeader('Connection', 'keep-alive');
    }
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    const id = `sub_${++this.subscriberSeq}`;
    const heartbeatTimer = setInterval(() => {
      try {
        if ((res as any).writableEnded || (res as any).destroyed) {
          this.removeSubscriber(sub);
          return;
        }
        res.write(': keepalive\n\n');
      } catch {
        this.removeSubscriber(sub);
      }
    }, HEARTBEAT_INTERVAL_MS);

    // Prevent heartbeat timer from keeping standalone test processes alive unnecessarily
    if (typeof (heartbeatTimer as any).unref === 'function') {
      (heartbeatTimer as any).unref();
    }

    const sub: AccountSyncSubscriber = {
      id,
      accountId: options.accountId,
      deviceId: options.deviceId,
      res,
      heartbeatTimer
    };

    let set = this.subscribersByAccount.get(options.accountId);
    if (!set) {
      set = new Set<AccountSyncSubscriber>();
      this.subscribersByAccount.set(options.accountId, set);
    }
    // Enforce per-account and global SSE subscriber caps by closing the oldest stale stream
    while (set.size >= MAX_SUBSCRIBERS_PER_ACCOUNT) {
      const oldest = set.values().next().value as AccountSyncSubscriber | undefined;
      if (!oldest) break;
      this.removeSubscriber(oldest);
      try {
        oldest.res.end();
      } catch {}
    }
    let totalCount = 0;
    for (const accountSubs of this.subscribersByAccount.values()) {
      totalCount += accountSubs.size;
    }
    if (totalCount >= MAX_TOTAL_SUBSCRIBERS) {
      for (const accountSubs of this.subscribersByAccount.values()) {
        const oldestAny = accountSubs.values().next().value as AccountSyncSubscriber | undefined;
        if (oldestAny) {
          this.removeSubscriber(oldestAny);
          try {
            oldestAny.res.end();
          } catch {}
          break;
        }
      }
    }
    set.add(sub);

    const sinceRev =
      typeof options.sinceRevision === 'number' && Number.isFinite(options.sinceRevision) && options.sinceRevision >= 0
        ? Math.floor(options.sinceRevision)
        : 0;
    const missedInfo = this.getJournalSince(options.accountId, sinceRev);
    const needsCatchup = sinceRev > 0 && options.currentRevision > sinceRev;

    this.sendSseFrame(
      res,
      'connected',
      {
        accountId: options.accountId,
        deviceId: options.deviceId,
        revision: options.currentRevision,
        updatedAt: options.currentUpdatedAt,
        needsCatchup,
        changedCollections: missedInfo.changedCollections
      },
      options.currentRevision
    );

    const cleanup = () => {
      this.removeSubscriber(sub);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);

    return cleanup;
  }
}
