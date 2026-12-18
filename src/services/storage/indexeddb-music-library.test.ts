import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicPlanV1Schema } from "../../domain/music-plan";
import { openDatabase, runTransaction, toLibraryError, type Migration } from "./indexeddb";
import {
  IndexedDbMusicLibrary,
  LIBRARY_DATABASE,
  LIBRARY_MIGRATIONS,
  LIBRARY_STORES,
} from "./indexeddb-music-library";
import { HISTORY_LIMIT, LibraryError, type HistoryEntry, type Preset } from "./music-library";

const demoPlan = MusicPlanV1Schema.parse({
  version: 1,
  title: "First light",
  bpm: 100,
  tracks: [
    { id: "melody", instrument: "sine", notes: [60, 64, 67, null, 72, 67, 64, null], gain: 0.18 },
    { id: "bass", instrument: "triangle", notes: [36, null, 43, null], gain: 0.12 },
  ],
});

const at = (ms: number): string => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
const preset = (id: string, change: Partial<Preset> = {}): Preset => ({
  id, name: `Preset ${id}`, plan: demoPlan, createdAt: at(0), updatedAt: at(0), ...change,
});
const entry = (id: string, ms: number): HistoryEntry => ({ id, prompt: `prompt ${id}`, plan: demoPlan, createdAt: at(ms) });

/** Store a record without the library's validation, as an older or damaged app would. */
async function putRaw(factory: IDBFactory, store: string, record: unknown): Promise<void> {
  const database = await openDatabase(factory, LIBRARY_DATABASE, LIBRARY_MIGRATIONS);
  await runTransaction(database, store, "readwrite", (transaction) => {
    transaction.objectStore(store).put(record);
  });
  database.close();
}

describe("IndexedDbMusicLibrary", () => {
  let factory: IDBFactory;
  let library: IndexedDbMusicLibrary;

  beforeEach(() => {
    factory = new IDBFactory();
    library = new IndexedDbMusicLibrary({ getFactory: () => factory });
  });
  afterEach(async () => {
    await library.close();
    vi.restoreAllMocks();
  });

  it("does not touch storage until the first call", async () => {
    const getFactory = vi.fn(() => factory);
    const lazy = new IndexedDbMusicLibrary({ getFactory });
    expect(getFactory).not.toHaveBeenCalled();
    await lazy.listPresets();
    expect(getFactory).toHaveBeenCalledTimes(1);
    await lazy.close();
  });

  it("lists presets most recently updated first", async () => {
    await library.savePreset(preset("old", { updatedAt: at(1) }));
    await library.savePreset(preset("new", { updatedAt: at(2) }));
    expect((await library.listPresets()).map((item) => item.id)).toEqual(["new", "old"]);
  });

  it("stores a preset's mixer", async () => {
    await library.savePreset(preset("mixed", { mixer: { lead: { preset: "tape", amount: 0.4 } } }));
    expect((await library.listPresets())[0].mixer).toEqual({ lead: { preset: "tape", amount: 0.4 } });
  });

  it("migrates presets saved before mixers", async () => {
    const old = await openDatabase(factory, LIBRARY_DATABASE, LIBRARY_MIGRATIONS.slice(0, 1));
    await runTransaction(old, LIBRARY_STORES.presets, "readwrite", (transaction) => {
      transaction.objectStore(LIBRARY_STORES.presets).put(preset("before"));
    });
    old.close();
    expect(await library.listPresets()).toEqual([{ ...preset("before"), mixer: {} }]);
  });

  it("replaces a preset saved again with the same id", async () => {
    await library.savePreset(preset("a"));
    await library.savePreset(preset("a", { name: "Renamed", updatedAt: at(5) }));
    expect(await library.listPresets()).toEqual([preset("a", { name: "Renamed", updatedAt: at(5) })]);
  });

  it("deletes a preset and ignores a missing id", async () => {
    await library.savePreset(preset("a"));
    await library.deletePreset("a");
    await library.deletePreset("missing");
    expect(await library.listPresets()).toEqual([]);
  });

  it("keeps data across connections", async () => {
    await library.savePreset(preset("a"));
    await library.close();
    const reopened = new IndexedDbMusicLibrary({ getFactory: () => factory });
    expect(await reopened.listPresets()).toHaveLength(1);
    await reopened.close();
  });

  it("lists history newest first and clears it", async () => {
    await library.appendHistory(entry("first", 1));
    await library.appendHistory(entry("second", 2));
    expect((await library.listHistory()).map((item) => item.id)).toEqual(["second", "first"]);
    await library.clearHistory();
    expect(await library.listHistory()).toEqual([]);
  });

  it("drops the oldest history entries beyond the limit", async () => {
    for (let index = 0; index < HISTORY_LIMIT + 2; index += 1) await library.appendHistory(entry(`e${index}`, index));
    const ids = (await library.listHistory()).map((item) => item.id);
    expect(ids).toHaveLength(HISTORY_LIMIT);
    expect(ids[0]).toBe(`e${HISTORY_LIMIT + 1}`);
    expect(ids).not.toContain("e0");
    expect(ids).not.toContain("e1");
  });

  it("rejects an invalid record and stores nothing", async () => {
    const invalid = { ...preset("a"), plan: { ...demoPlan, bpm: 9999 } };
    await expect(library.savePreset(invalid)).rejects.toMatchObject({ name: "LibraryError", kind: "invalid" });
    await expect(library.appendHistory({ ...entry("h", 0), createdAt: "yesterday" }))
      .rejects.toMatchObject({ kind: "invalid" });
    expect(await library.listPresets()).toEqual([]);
    expect(await library.listHistory()).toEqual([]);
  });

  it("leaves out stored records that fail validation and reports them", async () => {
    const onInvalidRecord = vi.fn();
    const damaged = { id: "damaged", name: "Old format" };
    await putRaw(factory, LIBRARY_STORES.presets, damaged);
    const reporting = new IndexedDbMusicLibrary({ getFactory: () => factory, onInvalidRecord });
    await reporting.savePreset(preset("good"));
    expect((await reporting.listPresets()).map((item) => item.id)).toEqual(["good"]);
    expect(onInvalidRecord).toHaveBeenCalledTimes(1);
    expect(onInvalidRecord.mock.calls[0].slice(0, 2)).toEqual([LIBRARY_STORES.presets, damaged]);
    await reporting.close();
  });

  it("reports missing or denied storage as unavailable, then recovers", async () => {
    let available = false;
    const flaky = new IndexedDbMusicLibrary({ getFactory: () => (available ? factory : undefined) });
    await expect(flaky.listPresets()).rejects.toMatchObject({ kind: "unavailable" });
    available = true;
    await expect(flaky.listPresets()).resolves.toEqual([]);
    await flaky.close();

    const denied = new IndexedDbMusicLibrary({
      getFactory: () => { throw new DOMException("denied", "SecurityError"); },
    });
    await expect(denied.listPresets()).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("reports a full disk as a quota error and commits nothing", async () => {
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(library.savePreset(preset("a"))).rejects.toMatchObject({ kind: "quota" });
    expect(await library.listPresets()).toEqual([]);
  });

  it("releases its connection so that another tab can upgrade the schema", async () => {
    await library.savePreset(preset("a"));
    const next: Migration[] = [...LIBRARY_MIGRATIONS, (database) => { database.createObjectStore("extra"); }];
    const upgraded = await openDatabase(factory, LIBRARY_DATABASE, next);
    expect(upgraded.version).toBe(LIBRARY_MIGRATIONS.length + 1);
    upgraded.close();
    // This build is now older than the stored schema.
    await expect(library.listPresets()).rejects.toMatchObject({ kind: "newer-version" });
  });
});

describe("openDatabase", () => {
  const first: Migration = (database) => { database.createObjectStore("items", { keyPath: "id" }); };

  it("runs only the migrations the stored version is missing", async () => {
    const factory = new IDBFactory();
    const second = vi.fn<Migration>((_database, transaction) => {
      transaction.objectStore("items").createIndex("name", "name");
    });
    (await openDatabase(factory, "db", [first])).close();
    const firstAgain = vi.fn(first);
    const database = await openDatabase(factory, "db", [firstAgain, second]);
    expect(firstAgain).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(database.version).toBe(2);
    database.close();
  });

  it("rejects as blocked while another connection holds the old version", async () => {
    const factory = new IDBFactory();
    const holder = await openDatabase(factory, "db", [first]);
    await expect(openDatabase(factory, "db", [first, () => {}])).rejects.toMatchObject({ kind: "blocked" });
    holder.close();
    // The blocked upgrade now completes. Its connection must not stay open,
    // or it would block this next upgrade in turn.
    const database = await openDatabase(factory, "db", [first, () => {}, () => {}]);
    expect(database.version).toBe(3);
    database.close();
  });
});

describe("runTransaction", () => {
  it("rejects with the request error that aborted the transaction", async () => {
    const database = await openDatabase(new IDBFactory(), "db", [
      (upgrading) => { upgrading.createObjectStore("items", { keyPath: "id" }); },
    ]);
    const failure = runTransaction(database, "items", "readwrite", (transaction) => {
      transaction.objectStore("items").add({ id: 1 });
      transaction.objectStore("items").add({ id: 1 });
    });
    await expect(failure).rejects.toMatchObject({ kind: "failed", cause: { name: "ConstraintError" } });
    database.close();
  });

  it("reports a quota failure that arrives as a transaction abort", async () => {
    // Browsers report a full disk at commit time, through `transaction.error`.
    const transaction = { error: new DOMException("full", "QuotaExceededError") } as IDBTransaction;
    const database = { transaction: () => transaction } as unknown as IDBDatabase;
    const failure = runTransaction(database, "items", "readwrite", () => {});
    transaction.onabort?.(new Event("abort"));
    await expect(failure).rejects.toMatchObject({ kind: "quota" });
  });
});

describe("toLibraryError", () => {
  it("keeps the original failure as the cause", () => {
    const cause = new DOMException("boom", "UnknownError");
    const error = toLibraryError(cause);
    expect(error).toBeInstanceOf(LibraryError);
    expect(error).toMatchObject({ kind: "failed", cause });
  });
});
