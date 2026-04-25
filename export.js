import { getPairsByDate, getAllPairs } from './storage.js';
import { toDPORecord, toLoraRecord } from './state.js';

async function compressBlob(blob) {
    const stream = blob.stream().pipeThrough(new CompressionStream('gzip'));
    const chunks = [];
    const reader = stream.getReader();
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
    }
    return new Blob(chunks, { type: 'application/gzip' });
}

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

async function doExport(pairs, filename, serializer = toDPORecord, gz = true) {
    const jsonl = pairs.map(serializer).join('\n');
    const raw = new Blob([jsonl], { type: 'application/x-ndjson' });
    triggerDownload(gz ? await compressBlob(raw) : raw, filename);
    toastr.success(`Exported ${pairs.length} pairs`);
}

export async function exportDateAsGz(date) {
    const pairs = await getPairsByDate(date);
    if (!pairs.length) { toastr.warning(`No pairs for ${date}`); return; }
    await doExport(pairs, `dpo_${date}.jsonl.gz`);
}

export async function exportAllAsGz() {
    const pairs = await getAllPairs();
    if (!pairs.length) { toastr.warning('No pairs to export'); return; }
    const today = new Date().toISOString().slice(0, 10);
    await doExport(pairs, `dpo_all_${today}.jsonl.gz`);
}

export async function exportDateAsJsonl(date) {
    const pairs = await getPairsByDate(date);
    if (!pairs.length) { toastr.warning(`No pairs for ${date}`); return; }
    await doExport(pairs, `dpo_${date}.jsonl`, toDPORecord, false);
}

export async function exportDateAsLoraGz(date) {
    const pairs = await getPairsByDate(date);
    if (!pairs.length) { toastr.warning(`No pairs for ${date}`); return; }
    await doExport(pairs, `lora_${date}.jsonl.gz`, toLoraRecord);
}

export async function exportAllAsLoraGz() {
    const pairs = await getAllPairs();
    if (!pairs.length) { toastr.warning('No pairs to export'); return; }
    const today = new Date().toISOString().slice(0, 10);
    await doExport(pairs, `lora_all_${today}.jsonl.gz`, toLoraRecord);
}
