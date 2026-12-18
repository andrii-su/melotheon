import type { z } from "zod";
import { openDatabase, runTransaction, type Migration } from "./indexeddb";
import {
  HISTORY_LIMIT,
  HistoryEntrySchema,
  LibraryError,
  PresetSchema,
  type HistoryEntry,
  type MusicLibrary,
  type Preset,
} from "./music-library";

export const LIBRARY_DATABASE = "melotheon";
export const LIBRARY_STORES = { presets: "presets", history: "history" } as const;
const HISTORY_BY_CREATED_AT = "createdAt";

export const LIBRARY_MIGRATIONS: readonly Migration[] = [
  (database) => {
    database.createObjectStore(LIBRARY_STORES.presets, { keyPath: "id" });
    database
      .createObjectStore(LIBRARY_STORES.history, { keyPath: "id" })
      .createIndex(HISTORY_BY_CREATED_AT, "createdAt");
  },
  // v2: presets carry mixer settings; older presets get an empty mixer.
  (_database, transaction) => {
    const presets = transaction.objectStore(LIBRARY_STORES.presets);
    const request = presets.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const record = cursor.value as Record<string, unknown>;
      if (record.mixer === undefined) cursor.update({ ...record, mixer: {} });
      cursor.continue();
    };
  },
];

export type LibraryStore = typeof LIBRARY_STORES[keyof typeof LIBRARY_STORES];

export interface IndexedDbMusicLibraryOptions {
  /** Returns the IndexedDB factory, or `undefined` where there is none. Called on first use. */
  getFactory?: () => IDBFactory | undefined;
  /** Called for each stored record that fails validation and is left out of a list. */
  onInvalidRecord?: (store: LibraryStore, record: unknown, error: z.ZodError) => void;
}

/** `MusicLibrary` on the browser's IndexedDB. Nothing touches storage until the first call. */
export class IndexedDbMusicLibrary implements MusicLibrary {
  readonly #getFactory: () => IDBFactory | undefined;
  readonly #onInvalidRecord: NonNullable<IndexedDbMusicLibraryOptions["onInvalidRecord"]>;
  #connection: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDbMusicLibraryOptions = {}) {
    this.#getFactory = options.getFactory ?? (() => globalThis.indexedDB);
    this.#onInvalidRecord = options.onInvalidRecord ?? ((store, _record, error) => {
      console.warn(`Skipped an invalid record in the "${store}" store.`, error);
    });
  }

  async listPresets(): Promise<Preset[]> {
    const presets = await this.#list(LIBRARY_STORES.presets, PresetSchema);
    return presets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async savePreset(preset: Preset): Promise<void> {
    const record = validate(PresetSchema, preset);
    await this.#write(LIBRARY_STORES.presets, (store) => {
      store.put(record);
    });
  }

  async deletePreset(id: string): Promise<void> {
    await this.#write(LIBRARY_STORES.presets, (store) => {
      store.delete(id);
    });
  }

  async listHistory(): Promise<HistoryEntry[]> {
    const entries = await this.#list(LIBRARY_STORES.history, HistoryEntrySchema);
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async appendHistory(entry: HistoryEntry): Promise<void> {
    const record = validate(HistoryEntrySchema, entry);
    await this.#write(LIBRARY_STORES.history, (store) => {
      store.put(record);
      // Count through the index: a damaged record without a timestamp is not in it
      // and the trimming cursor could never reach it.
      const count = store.index(HISTORY_BY_CREATED_AT).count();
      count.onsuccess = () => deleteOldest(store, count.result - HISTORY_LIMIT);
    });
  }

  async clearHistory(): Promise<void> {
    await this.#write(LIBRARY_STORES.history, (store) => {
      store.clear();
    });
  }

  /** Close the connection. A later call opens it again. */
  async close(): Promise<void> {
    const connection = this.#connection;
    this.#connection = null;
    if (connection) (await connection.catch(() => null))?.close();
  }

  async #list<T>(storeName: LibraryStore, schema: z.ZodType<T>): Promise<T[]> {
    const database = await this.#open();
    const records = await runTransaction<unknown[]>(database, storeName, "readonly", (transaction) =>
      transaction.objectStore(storeName).getAll());
    return records.flatMap((record) => {
      const parsed = schema.safeParse(record);
      if (parsed.success) return [parsed.data];
      this.#onInvalidRecord(storeName, record, parsed.error);
      return [];
    });
  }

  async #write(storeName: LibraryStore, work: (store: IDBObjectStore) => void): Promise<void> {
    const database = await this.#open();
    await runTransaction(database, storeName, "readwrite", (transaction) => {
      work(transaction.objectStore(storeName));
    });
  }

  #open(): Promise<IDBDatabase> {
    if (this.#connection) return this.#connection;
    const forget = (): void => {
      if (this.#connection === connection) this.#connection = null;
    };
    const connection: Promise<IDBDatabase> = this.#connect(forget);
    this.#connection = connection;
    // A failed open must not be cached: the next call tries again.
    connection.catch(forget);
    return connection;
  }

  async #connect(forget: () => void): Promise<IDBDatabase> {
    let factory: IDBFactory | undefined;
    try {
      factory = this.#getFactory();
    } catch (error) {
      // Reading `indexedDB` itself throws where storage is denied.
      throw new LibraryError("unavailable", "The browser does not allow local storage for this page.", { cause: error });
    }
    if (!factory) throw new LibraryError("unavailable", "This browser has no local storage for the library.");
    const database = await openDatabase(factory, LIBRARY_DATABASE, LIBRARY_MIGRATIONS);
    // Let a newer tab upgrade the schema instead of blocking it.
    database.onversionchange = () => {
      database.close();
      forget();
    };
    database.onclose = forget;
    return database;
  }
}

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new LibraryError("invalid", "The record is not valid and was not saved.", { cause: parsed.error });
}

function deleteOldest(store: IDBObjectStore, excess: number): void {
  if (excess <= 0) return;
  let remaining = excess;
  const cursorRequest = store.index(HISTORY_BY_CREATED_AT).openCursor();
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor || remaining === 0) return;
    cursor.delete();
    remaining -= 1;
    cursor.continue();
  };
}
