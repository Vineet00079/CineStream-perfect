/**
 * In-memory watch-party store (replaces Prisma + better-sqlite3 native SQLite
 * driver so the app runs cleanly in serverless/ephemeral Node.js containers).
 *
 * Persisted on `globalThis` so state survives Next.js dev hot-reloads.
 * NOTE: Data resets if the server process restarts or container sleeps.
 */

export interface PartyRecord {
  code: string;
  hostId: string;
  state: string | null;
  chat: string;
  createdAt: Date;
  lastSeen: Date;
}

const globalForStore = globalThis as unknown as {
  __cinestreamParties?: Map<string, PartyRecord>;
};

const parties: Map<string, PartyRecord> =
  globalForStore.__cinestreamParties ?? new Map<string, PartyRecord>();

globalForStore.__cinestreamParties = parties;

export const db = {
  party: {
    async findUnique({
      where,
    }: {
      where: { code: string };
    }): Promise<PartyRecord | null> {
      return parties.get(where.code) ?? null;
    },

    async create({
      data,
    }: {
      data: {
        code: string;
        hostId: string;
        state?: string | null;
        chat?: string;
        lastSeen?: Date;
      };
    }): Promise<PartyRecord> {
      const now = new Date();
      const record: PartyRecord = {
        code: data.code,
        hostId: data.hostId,
        state: data.state ?? null,
        chat: data.chat ?? "[]",
        createdAt: now,
        lastSeen: data.lastSeen ?? now,
      };
      parties.set(record.code, record);
      return record;
    },

    async update({
      where,
      data,
    }: {
      where: { code: string };
      data: {
        state?: string | null;
        chat?: string;
        lastSeen?: Date;
      };
    }): Promise<PartyRecord> {
      const existing = parties.get(where.code);
      if (!existing) {
        throw new Error(`Party not found: ${where.code}`);
      }
      const updated: PartyRecord = {
        ...existing,
        ...(data.state !== undefined ? { state: data.state } : {}),
        ...(data.chat !== undefined ? { chat: data.chat } : {}),
        ...(data.lastSeen !== undefined ? { lastSeen: data.lastSeen } : {}),
      };
      parties.set(where.code, updated);
      return updated;
    },

    async deleteMany({
      where,
    }: {
      where?: { lastSeen?: { lt: Date } };
    }): Promise<{ count: number }> {
      let count = 0;
      const cutoff = where?.lastSeen?.lt?.getTime();
      for (const [code, party] of parties.entries()) {
        if (cutoff === undefined || party.lastSeen.getTime() < cutoff) {
          parties.delete(code);
          count++;
        }
      }
      return { count };
    },
  },
};
