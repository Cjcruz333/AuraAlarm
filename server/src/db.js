import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../data');

const UPLOADS_DIR = path.join(__dirname, '../uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DEFAULT_DATA = {
  users: [],
  alarms: [],
  sleepSessions: [],
  locationReminders: [],
  calendarEvents: [],
  fitnessLogs: [],
  nutritionLogs: [],
  lovedOnePings: [],
  duoLinks: [],
  feedbackMessages: [],
  subscriptions: [],
  transactions: [],
  payments: [],
  referralRewards: [],
  trialConsumedEmails: [],
  trialDeviceHashes: [],
  uploadedPhotos: [],
  uploadedReceipts: []
};

const cloneData = data => JSON.parse(JSON.stringify(data));
const emptyData = () => cloneData(DEFAULT_DATA);
const normalizeData = data => ({ ...emptyData(), ...cloneData(data || {}) });

export class Database {
  constructor({ dataDir = DATA_DIR, databaseUrl = process.env.DATABASE_URL, pool = null } = {}) {
    this.dataDir = dataDir;
    this.dbFile = path.join(dataDir, 'database.json');
    this.pool = pool || (databaseUrl ? new Pool({ connectionString: databaseUrl }) : null);
    this.writeQueue = Promise.resolve();
    this.data = this.pool ? emptyData() : this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.dbFile)) {
        const raw = fs.readFileSync(this.dbFile, 'utf-8');
        const normalized = normalizeData(JSON.parse(raw));
        this.migratePayments(normalized);
        return normalized;
      }
    } catch (err) {
      console.error('Failed to load database.json, initializing defaults:', err);
    }
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.dbFile, JSON.stringify(emptyData(), null, 2), 'utf-8');
    return emptyData();
  }

  migratePayments(data = this.data) {
    if (!data.payments) {
      data.payments = [];
    }
    const existingIds = new Set(data.payments.map(p => p.id));
    let addedCount = 0;
    for (const t of (data.transactions || [])) {
      if (!existingIds.has(t.id)) {
        data.payments.push({
          id: t.id,
          userId: t.userId,
          userName: t.userName || '',
          userEmail: t.userEmail || '',
          plan: t.planName || t.planId || 'Aura Pro',
          planId: t.planId || 'pro_monthly',
          amount: t.amount || 0,
          currency: t.currency || 'NGN',
          dateSubmitted: t.createdAt || new Date().toISOString(),
          proofReference: t.transactionReference || t.reference || '',
          receiptUrl: t.receiptUrl || null,
          senderName: t.senderName || '',
          senderBank: t.senderBank || '',
          status: t.status === 'approved' ? 'confirmed' : (t.status === 'rejected' ? 'rejected' : 'pending'),
          confirmedBy: t.approvedBy || t.rejectedBy || null,
          dateConfirmed: t.verifiedAt || t.rejectedAt || null,
          rejectionReason: t.rejectionReason || null,
          notes: t.notes || ''
        });
        addedCount++;
      }
    }
    return addedCount;
  }

  async initialize() {
    if (!this.pool) {
      this.migratePayments(this.data);
      if (process.env.NODE_ENV === 'production') {
        throw new Error('DATABASE_URL is required in production');
      }
      return;
    }

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS auraalarm_state (
        id SMALLINT PRIMARY KEY CHECK (id = 1),
        payload JSONB NOT NULL
      )
    `);

    // PostgreSQL payments table for dedicated records, accounting and tax auditing
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS payments (
        id VARCHAR(64) PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        plan VARCHAR(128) NOT NULL,
        amount NUMERIC NOT NULL,
        currency VARCHAR(16) DEFAULT 'NGN',
        date_submitted TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        proof_reference VARCHAR(256),
        receipt_url TEXT,
        sender_name VARCHAR(256),
        sender_bank VARCHAR(256),
        status VARCHAR(32) NOT NULL DEFAULT 'pending',
        confirmed_by VARCHAR(128),
        date_confirmed TIMESTAMP WITH TIME ZONE,
        rejection_reason TEXT,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Dedicated table for durable user-uploaded photos (separate from user/alarm records)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS uploaded_photos (
        filename VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        mime_type VARCHAR(64) NOT NULL,
        data BYTEA NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await this.pool.query(`
      CREATE INDEX IF NOT EXISTS idx_uploaded_photos_user_id ON uploaded_photos (user_id)
    `);

    // Dedicated table for durable admin-only payment proof receipts
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS uploaded_receipts (
        filename VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        mime_type VARCHAR(64) NOT NULL,
        data BYTEA NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await this.pool.query(`
      CREATE INDEX IF NOT EXISTS idx_uploaded_receipts_user_id ON uploaded_receipts (user_id)
    `);

    const result = await this.pool.query(
      'SELECT payload FROM auraalarm_state WHERE id = 1'
    );

    if (result.rows.length > 0) {
      this.data = normalizeData(result.rows[0].payload);
      const migrated = this.migratePayments(this.data);
      if (migrated > 0) {
        await this.save();
      }
      return;
    }

    this.data = emptyData();
    await this.save();
  }

  save(data = this.data) {
    if (!this.pool) {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.dbFile, JSON.stringify(data, null, 2), 'utf-8');
      return;
    }

    const snapshot = JSON.stringify(data);
    const write = this.writeQueue.then(() => this.persistSnapshot(snapshot));
    this.writeQueue = write.catch(err => {
      console.error('Failed to persist database state:', err);
    });
    return write;
  }

  persistSnapshot(snapshot) {
    return this.pool.query(
      `INSERT INTO auraalarm_state (id, payload)
       VALUES (1, $1::jsonb)
       ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload`,
      [snapshot]
    );
  }

  mutate(mutator) {
    if (!this.pool) {
      const next = normalizeData(this.data);
      const result = mutator(next);
      this.save(next);
      this.data = next;
      return result;
    }

    const operation = this.writeQueue.then(async () => {
      const next = normalizeData(this.data);
      const result = mutator(next);
      await this.persistSnapshot(JSON.stringify(next));
      this.data = next;
      return result;
    });
    this.writeQueue = operation.catch(err => {
      console.error('Failed to persist database state:', err);
    });
    return operation;
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
    }
  }

  // Generic helpers
  find(collection, filterFn) {
    return (this.data[collection] || []).filter(filterFn);
  }

  findOne(collection, filterFn) {
    return (this.data[collection] || []).find(filterFn) || null;
  }

  insert(collection, item) {
    return this.mutate(data => {
      if (!data[collection]) {
        data[collection] = [];
      }
      data[collection].push(item);
      return item;
    });
  }

  update(collection, filterFn, updateData) {
    return this.mutate(data => {
      let updated = null;
      data[collection] = (data[collection] || []).map(item => {
        if (filterFn(item)) {
          updated = { ...item, ...updateData, updatedAt: new Date().toISOString() };
          return updated;
        }
        return item;
      });
      return updated;
    });
  }

  delete(collection, filterFn) {
    return this.mutate(data => {
      const beforeCount = (data[collection] || []).length;
      data[collection] = (data[collection] || []).filter(item => !filterFn(item));
      return beforeCount > data[collection].length;
    });
  }

  // --- Durable Photo Storage (PostgreSQL uploaded_photos table, or uploadedPhotos in local mode) ---
  async savePhoto({ filename, userId, mimeType, buffer }) {
    const cleanName = path.basename(String(filename || ''));
    const sizeBytes = buffer.length;
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO uploaded_photos (filename, user_id, mime_type, data, size_bytes)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (filename) DO UPDATE
           SET user_id = EXCLUDED.user_id, mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, size_bytes = EXCLUDED.size_bytes`,
        [cleanName, String(userId), mimeType, buffer, sizeBytes]
      );
      return { filename: cleanName, userId: String(userId), mimeType, sizeBytes };
    }
    return this.mutate(data => {
      if (!data.uploadedPhotos) data.uploadedPhotos = [];
      data.uploadedPhotos = data.uploadedPhotos.filter(p => p.filename !== cleanName);
      const record = {
        filename: cleanName,
        userId: String(userId),
        mimeType,
        dataBase64: buffer.toString('base64'),
        sizeBytes,
        createdAt: new Date().toISOString()
      };
      data.uploadedPhotos.push(record);
      return record;
    });
  }

  async getPhoto(filename) {
    const cleanName = path.basename(String(filename || ''));
    if (!cleanName) return null;
    if (this.pool) {
      const res = await this.pool.query(
        `SELECT filename, user_id, mime_type, data, size_bytes FROM uploaded_photos WHERE filename = $1`,
        [cleanName]
      );
      if (res.rows.length === 0) return null;
      const row = res.rows[0];
      return {
        filename: row.filename,
        userId: row.user_id,
        mimeType: row.mime_type,
        buffer: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
        sizeBytes: row.size_bytes
      };
    }
    const item = (this.data.uploadedPhotos || []).find(p => p.filename === cleanName);
    if (!item) return null;
    return {
      filename: item.filename,
      userId: item.userId,
      mimeType: item.mimeType,
      buffer: Buffer.from(item.dataBase64, 'base64'),
      sizeBytes: item.sizeBytes
    };
  }

  async countUserPhotos(userId) {
    if (this.pool) {
      const res = await this.pool.query(
        `SELECT COUNT(*)::int AS cnt FROM uploaded_photos WHERE user_id = $1`,
        [String(userId)]
      );
      return res.rows[0]?.cnt || 0;
    }
    return (this.data.uploadedPhotos || []).filter(p => String(p.userId) === String(userId)).length;
  }

  async deletePhoto(filename, userId = null) {
    const cleanName = path.basename(String(filename || ''));
    if (!cleanName) return false;
    if (this.pool) {
      const res = userId
        ? await this.pool.query(`DELETE FROM uploaded_photos WHERE filename = $1 AND user_id = $2`, [cleanName, String(userId)])
        : await this.pool.query(`DELETE FROM uploaded_photos WHERE filename = $1`, [cleanName]);
      return res.rowCount > 0;
    }
    return this.delete('uploadedPhotos', p => p.filename === cleanName && (!userId || String(p.userId) === String(userId)));
  }

  async deleteUserPhotos(userId) {
    if (this.pool) {
      await this.pool.query(`DELETE FROM uploaded_photos WHERE user_id = $1`, [String(userId)]);
      return true;
    }
    return this.delete('uploadedPhotos', p => String(p.userId) === String(userId));
  }

  // --- Durable Admin-Only Receipt Storage (PostgreSQL uploaded_receipts table, or uploadedReceipts in local mode) ---
  async saveReceipt({ filename, userId, mimeType, buffer }) {
    const cleanName = path.basename(String(filename || ''));
    const sizeBytes = buffer.length;
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO uploaded_receipts (filename, user_id, mime_type, data, size_bytes)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (filename) DO UPDATE
           SET user_id = EXCLUDED.user_id, mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, size_bytes = EXCLUDED.size_bytes`,
        [cleanName, String(userId), mimeType, buffer, sizeBytes]
      );
      return { filename: cleanName, userId: String(userId), mimeType, sizeBytes };
    }
    return this.mutate(data => {
      if (!data.uploadedReceipts) data.uploadedReceipts = [];
      data.uploadedReceipts = data.uploadedReceipts.filter(r => r.filename !== cleanName);
      const record = {
        filename: cleanName,
        userId: String(userId),
        mimeType,
        dataBase64: buffer.toString('base64'),
        sizeBytes,
        createdAt: new Date().toISOString()
      };
      data.uploadedReceipts.push(record);
      return record;
    });
  }

  async getReceipt(filename) {
    const cleanName = path.basename(String(filename || ''));
    if (!cleanName) return null;
    if (this.pool) {
      const res = await this.pool.query(
        `SELECT filename, user_id, mime_type, data, size_bytes FROM uploaded_receipts WHERE filename = $1`,
        [cleanName]
      );
      if (res.rows.length === 0) return null;
      const row = res.rows[0];
      return {
        filename: row.filename,
        userId: row.user_id,
        mimeType: row.mime_type,
        buffer: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
        sizeBytes: row.size_bytes
      };
    }
    const item = (this.data.uploadedReceipts || []).find(r => r.filename === cleanName);
    if (!item) return null;
    return {
      filename: item.filename,
      userId: item.userId,
      mimeType: item.mimeType,
      buffer: Buffer.from(item.dataBase64, 'base64'),
      sizeBytes: item.sizeBytes
    };
  }

  async countUserReceipts(userId) {
    if (this.pool) {
      const res = await this.pool.query(
        `SELECT COUNT(*)::int AS cnt FROM uploaded_receipts WHERE user_id = $1`,
        [String(userId)]
      );
      return res.rows[0]?.cnt || 0;
    }
    return (this.data.uploadedReceipts || []).filter(r => String(r.userId) === String(userId)).length;
  }

  async deleteUserReceipts(userId) {
    if (this.pool) {
      await this.pool.query(`DELETE FROM uploaded_receipts WHERE user_id = $1`, [String(userId)]);
      return true;
    }
    return this.delete('uploadedReceipts', r => String(r.userId) === String(userId));
  }
}

export const db = new Database();
export { UPLOADS_DIR };
