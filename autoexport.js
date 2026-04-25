import { extension_settings } from '../../../extensions.js';
import { onPairWritten } from './storage.js';
import { EXT_NAME, toDPORecord } from './state.js';

const FLUSH_MS = 4000;
const MAX_QUEUE = 500; // drop oldest pairs if server is persistently unreachable

let queue = [];
let flushTimer = null;
let unsubscribe = null;

function baseServerUrl() {
    return (extension_settings[EXT_NAME]?.autoExportUrl || 'http://localhost:5678').replace(/\/$/, '');
}

async function flush() {
    flushTimer = null;
    if (!queue.length) return;
    const batch = queue.splice(0);
    const url = `${baseServerUrl()}/collect`;
    try {
        const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-ndjson' },
            body: batch.map(toDPORecord).join('\n'),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        console.log(`[DPO AutoExport] Sent ${batch.length} pair(s) to ${url}`);
    } catch (err) {
        console.error('[DPO AutoExport] Send failed:', err);
        queue.unshift(...batch);
        // Cap queue to prevent unbounded growth when server is unreachable.
        if (queue.length > MAX_QUEUE) {
            const dropped = queue.length - MAX_QUEUE;
            queue.splice(0, dropped);
            console.warn(`[DPO AutoExport] Queue capped — dropped ${dropped} oldest pair(s)`);
        }
        toastr.warning(`DPO AutoExport: send failed — ${err.message}`, '', { timeOut: 4000 });
    }
}

// Best-effort synchronous send for tab close. sendBeacon is guaranteed to fire
// even when the page is unloading, unlike an async fetch.
function flushSync() {
    if (!queue.length) return;
    const body = queue.splice(0).map(toDPORecord).join('\n');
    navigator.sendBeacon(`${baseServerUrl()}/collect`,
        new Blob([body], { type: 'application/x-ndjson' }));
}

function scheduleFlush() {
    if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
}

function onWrite(pairs) {
    queue.push(...pairs);
    scheduleFlush();
}

export function initAutoExport() {
    if (unsubscribe) destroyAutoExport();
    unsubscribe = onPairWritten(onWrite);
    window.addEventListener('beforeunload', flushSync);
    console.log(`[DPO AutoExport] Active → ${baseServerUrl()}`);
}

export function destroyAutoExport() {
    unsubscribe?.();
    unsubscribe = null;
    clearTimeout(flushTimer);
    flushTimer = null;
    window.removeEventListener('beforeunload', flushSync);
}

export async function testConnection() {
    try {
        const resp = await fetch(`${baseServerUrl()}/health`, { signal: AbortSignal.timeout(3000) });
        return resp.ok;
    } catch {
        return false;
    }
}
