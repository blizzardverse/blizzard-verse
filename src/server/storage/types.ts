export interface PutOptions {
  contentType: string;
  cacheControl?: string;
}

export interface StorageDriver {
  put(key: string, body: Buffer | Uint8Array, opts: PutOptions): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** Deletes every object under `prefix` (must end with "/"); returns the number removed. */
  deletePrefix(prefix: string): Promise<number>;
  /** null when the backend can't report it cheaply (S3). */
  stats(): Promise<{ objects: number; bytes: number } | null>;
}
