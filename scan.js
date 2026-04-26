import { cleanText } from './state.js';
import { writePairsBatch } from './storage.js';

function getHeaders() {
    return SillyTavern.getContext().getRequestHeaders();
}

async function fetchAllChatInfos() {
    const res = await fetch('/api/chats/recent', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ max: Number.MAX_SAFE_INTEGER }),
    });
    if (!res.ok) throw new Error(`/api/chats/recent returned ${res.status}`);
    return res.json();
}

async function fetchCharMessages(avatarUrl, fileId) {
    const res = await fetch('/api/chats/get', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ avatar_url: avatarUrl, file_name: fileId }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
}

async function fetchGroupMessages(groupId) {
    const res = await fetch('/api/chats/group/get', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ id: groupId }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
}

function buildPromptFromHistory(messages, upToIndex) {
    return messages
        .slice(0, upToIndex)
        .filter(m => m.mes != null && !m.chat_metadata)
        .map(m => `${m.is_user ? 'USER' : m.name}: ${m.mes}`)
        .join('\n');
}

// Extract DPO pairs from a flat message array.
// Only messages with multiple swipes yield pairs — the accepted swipe is chosen,
// all other swipes become rejected. Each rejected swipe gets its own msgKey.
function extractPairs(messages, chatId) {
    const pairs = [];
    for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        if (!msg || msg.is_user || msg.chat_metadata) continue;

        const swipes = msg.swipes?.length ? msg.swipes : [msg.mes];
        if (swipes.length < 2) continue;

        const chosenIdx = msg.swipe_id ?? 0;
        const chosen = cleanText(swipes[chosenIdx] ?? msg.mes);
        const prompt = buildPromptFromHistory(messages, i);

        swipes.forEach((swipe, idx) => {
            if (idx === chosenIdx) return;
            const rejected = cleanText(swipe);
            if (!rejected || rejected === chosen) return;
            pairs.push({
                prompt,
                rejected,
                chosen,
                source: 'scan_swipe',
                char: msg.name,
                chat_id: chatId,
                msgKey: `${chatId}:${msg.send_date}:${idx}`,
            });
        });
    }
    return pairs;
}

// Scan all chats modified within the past `days` days (0 = all).
// Calls onProgress(current, total, chatName) during the scan.
// Returns { scanned, imported } counts.
export async function scanHistory(days, onProgress) {
    const allInfos = await fetchAllChatInfos();

    const cutoff = days > 0 ? Date.now() - days * 24 * 60 * 60 * 1000 : 0;
    const infos = cutoff
        ? allInfos.filter(c => new Date(c.last_mes ?? 0).getTime() >= cutoff)
        : allInfos;

    let imported = 0;
    for (let i = 0; i < infos.length; i++) {
        const info = infos[i];
        const label = info.file_id ?? info.file_name ?? '?';
        onProgress?.(i + 1, infos.length, label);

        let messages;
        if (info.group) {
            messages = await fetchGroupMessages(info.group);
        } else if (info.avatar) {
            const fileId = (info.file_id ?? info.file_name ?? '').replace(/\.jsonl$/, '');
            messages = await fetchCharMessages(info.avatar, fileId);
        } else {
            continue;
        }

        if (!messages.length) continue;

        const chatId = info.file_id ?? info.file_name ?? label;
        const pairs = extractPairs(messages, chatId);
        if (pairs.length) {
            imported += await writePairsBatch(pairs);
        }
    }

    return { scanned: infos.length, imported };
}
