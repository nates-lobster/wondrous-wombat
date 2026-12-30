import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';

export interface StoredObjectMeta {
  objectKey: string;
  byteSize: number;
  sha256: string;
  storageBackend: 'local' | 'r2';
}

export type ObjectStoreCategory = 'feedback' | 'pdfs' | 'crops' | 'pages' | 'index';

export interface ObjectStore {
  readonly backend: 'local' | 'r2';
  put(category: ObjectStoreCategory, ext: string, buffer: Buffer): Promise<StoredObjectMeta>;
  getBuffer(objectKey: string): Promise<Buffer>;
  getStream(objectKey: string): Readable;
  exists(objectKey: string): boolean;
  delete(objectKey: string): Promise<void>;
}

const SAFE_KEY_RE = /^(feedback|pdfs|crops|pages|index)\/[a-f0-9-]{16,64}\.[a-z0-9]{1,8}$/;
const SAFE_EXT_RE = /^[a-z0-9]{1,8}$/;

export function isValidObjectKey(key: string): boolean {
  return SAFE_KEY_RE.test(key);
}

/**
 * Local filesystem ObjectStore confined strictly inside baseDir via
 * path.resolve + prefix check so user input can never traverse directories.
 */
export class LocalDiskObjectStore implements ObjectStore {
  readonly backend = 'local' as const;
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
    for (const sub of ['feedback', 'pdfs', 'crops', 'pages', 'index']) {
      fs.mkdirSync(path.join(this.baseDir, sub), { recursive: true });
    }
  }

  private resolveSafePath(objectKey: string): string {
    if (!isValidObjectKey(objectKey)) {
      throw new Error('Invalid object key.');
    }
    const resolved = path.resolve(this.baseDir, objectKey);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new Error('Path traversal rejected.');
    }
    return resolved;
  }

  async put(
    category: ObjectStoreCategory,
    ext: string,
    buffer: Buffer
  ): Promise<StoredObjectMeta> {
    const cleanExt = ext.toLowerCase().replace(/^\./, '');
    if (!SAFE_EXT_RE.test(cleanExt)) {
      throw new Error('Invalid file extension.');
    }
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const objectKey = `${category}/${crypto.randomUUID()}.${cleanExt}`;
    const fullPath = this.resolveSafePath(objectKey);
    await fs.promises.writeFile(fullPath, buffer);
    return {
      objectKey,
      byteSize: buffer.byteLength,
      sha256,
      storageBackend: 'local',
    };
  }

  async getBuffer(objectKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(objectKey);
    return fs.promises.readFile(fullPath);
  }

  getStream(objectKey: string): Readable {
    const fullPath = this.resolveSafePath(objectKey);
    return fs.createReadStream(fullPath);
  }

  exists(objectKey: string): boolean {
    try {
      const fullPath = this.resolveSafePath(objectKey);
      return fs.existsSync(fullPath);
    } catch {
      return false;
    }
  }

  async delete(objectKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(objectKey);
    await fs.promises.rm(fullPath, { force: true });
  }
}

/**
 * Cloudflare R2 / S3-compatible adapter slot. Ready to swap in via
 * STORAGE_BACKEND=r2 and R2_* environment variables without changing callers.
 */
export class R2ObjectStore implements ObjectStore {
  readonly backend = 'r2' as const;
  private readonly bucket: string;
  private readonly endpoint: string;

  constructor(opts: { bucket: string; endpoint: string; accessKeyId: string; secretAccessKey: string }) {
    if (!opts.bucket || !opts.endpoint || !opts.accessKeyId || !opts.secretAccessKey) {
      throw new Error(
        'STORAGE_BACKEND=r2 requires R2_BUCKET, R2_ENDPOINT, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.'
      );
    }
    this.bucket = opts.bucket;
    this.endpoint = opts.endpoint;
  }

  async put(): Promise<StoredObjectMeta> {
    throw new Error(
      `R2 adapter stub active for bucket "${this.bucket}" (${this.endpoint}). Wire @aws-sdk/client-s3 to enable remote writes.`
    );
  }
  async getBuffer(): Promise<Buffer> {
    throw new Error('R2 adapter stub: wire @aws-sdk/client-s3 for remote reads.');
  }
  getStream(): Readable {
    throw new Error('R2 adapter stub: wire @aws-sdk/client-s3 for remote streams.');
  }
  exists(): boolean {
    return false;
  }
  async delete(): Promise<void> {
    throw new Error('R2 adapter stub: wire @aws-sdk/client-s3 for remote deletes.');
  }
}

export function createObjectStore(dataDir: string): ObjectStore {
  const mode = (process.env.STORAGE_BACKEND || 'local').toLowerCase();
  if (mode === 'r2') {
    return new R2ObjectStore({
      bucket: process.env.R2_BUCKET || '',
      endpoint: process.env.R2_ENDPOINT || '',
      accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    });
  }
  return new LocalDiskObjectStore(path.join(dataDir, 'assets'));
}
