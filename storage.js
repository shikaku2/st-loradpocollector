import { cleanPair } from './state.js';

const DB_NAME = 'dpo_collector';
const DB_VERSION = 2;
const STORE = 'pairs';

const pairWrittenListeners = new Set();

// Register a callback invoked with the array of pairs after each successful write.
// Returns an unsubscribe function.
export function onPairWritten(cb) {
    pairWrittenListeners.add(cb);
    return () => pairWrittenListeners.delete(cb);
}

function notifyListeners(pairs) {
    pairWrittenListeners.forEach(cb => {
        try { cb(pairs); } catch (e) { console.error('[DPO Collector] Listener error:', e); }
    });
}

let _db = null;

function openDB() {
    if (_db) return Promise.resolve(_db);
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            let store;
            if (!db.objectStoreNames.contains(STORE)) {
                store = db.createObjectStore(STORE, { autoIncrement: true });
                store.createIndex('date', 'date', { unique: false });
                store.createIndex('ts', 'ts', { unique: false });
            } else {
                store = e.target.transaction.objectStore(STORE);
            }
            // v2: msgKey index for scan deduplication
            if (!store.indexNames.contains('msgKey')) {
                store.createIndex('msgKey', 'msgKey', { unique: true });
            }
        };
        req.onsuccess = (e) => { _db = e.target.result; resolve(_db); };
        req.onerror = () => reject(req.error);
    });
}

function promisifyRequest(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function txComplete(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Transaction aborted'));
    });
}

export async function writePair(pair) {
    const clean = cleanPair(pair);
    if (!clean.chosen || !clean.rejected || clean.chosen === clean.rejected) return;
    const db = await openDB();
    const date = new Date().toISOString().slice(0, 10);
    const record = { ...clean, date, ts: new Date().toISOString() };
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).add(record);
    await txComplete(tx);
    notifyListeners([record]);
}

export async function writePairs(pairs) {
    if (!pairs.length) return;
    const db = await openDB();
    const date = new Date().toISOString().slice(0, 10);
    const ts = new Date().toISOString();
    const records = pairs
        .map(p => cleanPair(p))
        .filter(p => p.chosen && p.rejected && p.chosen !== p.rejected)
        .map(p => ({ ...p, date, ts }));
    if (!records.length) return;
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const r of records) store.add(r);
    await txComplete(tx);
    notifyListeners(records);
}

// Write a batch of pairs from a historical scan, skipping duplicates by msgKey.
// Returns count of new records written.
export async function writePairsBatch(pairs) {
    if (!pairs.length) return 0;
    const db = await openDB();
    const date = new Date().toISOString().slice(0, 10);
    const ts = new Date().toISOString();
    let written = 0;

    for (const pair of pairs) {
        const clean = cleanPair(pair);
        if (!clean.chosen || !clean.rejected || clean.chosen === clean.rejected) continue;
        const record = { ...clean, date, ts };
        const tx = db.transaction(STORE, 'readwrite');
        try {
            tx.objectStore(STORE).add(record);
            await txComplete(tx);
            written++;
        } catch {
            // unique constraint on msgKey — duplicate, skip
        }
    }

    if (written) notifyListeners([]);
    return written;
}

export async function getPairsByDate(date) {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('date');
    return promisifyRequest(index.getAll(IDBKeyRange.only(date)));
}

export async function getAllPairs() {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    return promisifyRequest(tx.objectStore(STORE).getAll());
}

// Returns a Map<date, count> in a single index scan — no full materialization.
export async function getDateCounts() {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('date');
    const counts = new Map();
    await new Promise((resolve, reject) => {
        const req = index.openCursor();
        req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (!cursor) { resolve(); return; }
            counts.set(cursor.key, (counts.get(cursor.key) ?? 0) + 1);
            cursor.continue();
        };
        req.onerror = () => reject(req.error);
    });
    return counts;
}

export async function getCountForDate(date) {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('date');
    return promisifyRequest(index.count(IDBKeyRange.only(date)));
}

export async function getTotalCount() {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    return promisifyRequest(tx.objectStore(STORE).count());
}

export async function clearAllPairs() {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await txComplete(tx);
}
