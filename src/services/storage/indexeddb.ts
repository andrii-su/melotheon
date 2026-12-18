import { LibraryError } from "./music-library";

/**
 * One schema step. The step at index `n` upgrades a database from version `n`
 * to `n + 1`, inside the upgrade transaction. Never edit a released step:
 * append a new one, and migrate existing records there.
 */
export type Migration = (database: IDBDatabase, transaction: IDBTransaction) => void;

/** Translate an IndexedDB failure into a `LibraryError`, keeping it as `cause`. */
export function toLibraryError(error: unknown): LibraryError {
  if (error instanceof LibraryError) return error;
  const name = error instanceof Error ? error.name : "";
  const options = { cause: error };
  if (name === "QuotaExceededError") {
    return new LibraryError("quota", "Browser storage is full. Delete presets or history, then try again.", options);
  }
  if (name === "VersionError") {
    return new LibraryError("newer-version", "The saved library was created by a newer version of the app.", options);
  }
  if (name === "SecurityError") {
    return new LibraryError("unavailable", "The browser does not allow local storage for this page.", options);
  }
  return new LibraryError("failed", "The local library could not complete the operation.", options);
}

/**
 * Open `name` at version `migrations.length`, running the missing migrations.
 *
 * Rejects with kind `blocked` when another connection prevents the upgrade.
 * The upgrade still runs once that connection closes, although this call has
 * already failed; the next open finds the new version. Rejects with
 * `newer-version` when the stored version is higher, and `unavailable` when the
 * browser refuses storage access.
 */
export function openDatabase(
  factory: IDBFactory,
  name: string,
  migrations: readonly Migration[],
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, migrations.length);
    } catch (error) {
      reject(toLibraryError(error));
      return;
    }
    let blocked = false;
    request.onupgradeneeded = (event) => {
      const transaction = request.transaction;
      if (!transaction) return;
      for (const migrate of migrations.slice(event.oldVersion)) migrate(request.result, transaction);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new LibraryError("blocked", "The library is open in another tab with an older version. Close it, then try again."));
    };
    request.onsuccess = () => {
      // The caller was already told the open failed; do not keep a hidden connection.
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(toLibraryError(request.error));
  });
}

/**
 * Run `work` in one transaction and settle when the transaction does.
 *
 * Resolves on commit with the result of the request `work` returned, if any.
 * A throw inside `work` aborts the transaction. Rejects with a `LibraryError`.
 */
export function runTransaction<T = void>(
  database: IDBDatabase,
  stores: string | string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => IDBRequest<T> | void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      const transaction = database.transaction(stores, mode);
      let thrown: unknown;
      let request: IDBRequest<T> | void;
      transaction.oncomplete = () => resolve((request ? request.result : undefined) as T);
      transaction.onabort = () => reject(toLibraryError(thrown ?? transaction.error));
      try {
        request = work(transaction);
      } catch (error) {
        thrown = error;
        transaction.abort();
      }
    } catch (error) {
      reject(toLibraryError(error));
    }
  });
}
