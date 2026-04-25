import { eventSource, event_types } from '../../../events.js';
import { writePairs } from './storage.js';
import { updateBadgeCount } from './ui.js';
import { pendingCaptures, buildPrompt, getSwipes } from './state.js';

async function persistPairs(pairs) {
    const unique = pairs.filter((p, i, arr) =>
        p.rejected !== p.chosen && arr.findIndex(q => q.rejected === p.rejected) === i
    );
    if (!unique.length) return;
    await writePairs(unique);
    updateBadgeCount();
}

export function initCapture() {
    eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
    eventSource.on(event_types.MESSAGE_EDITED, onMessageEdited);
    eventSource.on(event_types.MESSAGE_SWIPED, onMessageSwiped);
    eventSource.on(event_types.MESSAGE_DELETED, onMessageDeleted);
    eventSource.on(event_types.CHAT_CHANGED, onChatChanged);
}

function fanOut(swipes, chosen, prompt, meta) {
    return swipes
        .filter(s => s !== chosen)
        .map(rejected => ({ prompt, rejected, chosen, ...meta }));
}

function onMessageReceived(messageId) {
    const ctx = SillyTavern.getContext();
    const msg = ctx.chat[messageId];
    if (!msg || msg.is_user) return;

    // Flush the previous assistant message if the user accepted it via swipe (no edit).
    const prevAssistantId = messageId - 2;
    const prev = pendingCaptures[prevAssistantId];
    if (prev) {
        const prevMsg = ctx.chat[prevAssistantId];
        if (prevMsg) {
            const chosen = prev.originalOutput;
            const pairs = fanOut(prev.swipesAtCapture, chosen, buildPrompt(prevAssistantId), {
                source: 'swipe_fanout', char: prevMsg.name, chat_id: ctx.chatId,
            });
            persistPairs(pairs);
        }
        delete pendingCaptures[prevAssistantId];
    }

    pendingCaptures[messageId] = {
        originalOutput: msg.mes,
        swipesAtCapture: getSwipes(msg),
        swipeIdAtCapture: msg.swipe_id ?? 0,
    };
}

function onMessageEdited(messageId) {
    const pending = pendingCaptures[messageId];
    if (!pending) return;

    const ctx = SillyTavern.getContext();
    const msg = ctx.chat[messageId];
    if (!msg || msg.is_user) return;

    const chosen = msg.mes;

    // Union of live swipes + snapshot swipes, deduplicated by persistPairs.
    const allCandidates = [...new Set([...getSwipes(msg), ...pending.swipesAtCapture])];
    const pairs = fanOut(allCandidates, chosen, buildPrompt(messageId), {
        source: 'edit_fanout', char: msg.name, chat_id: ctx.chatId,
    });
    persistPairs(pairs);

    delete pendingCaptures[messageId];
}

function onMessageSwiped(messageId) {
    if (!pendingCaptures[messageId]) return;

    const ctx = SillyTavern.getContext();
    const msg = ctx.chat[messageId];
    if (!msg || msg.is_user) return;

    const chosenSwipeId = msg.swipe_id ?? 0;
    const chosen = msg.swipes?.[chosenSwipeId] ?? msg.mes;

    // Update snapshot so MESSAGE_EDITED sees accumulated swipe history.
    pendingCaptures[messageId] = {
        originalOutput: chosen,
        swipesAtCapture: getSwipes(msg),
        swipeIdAtCapture: chosenSwipeId,
    };
}

function onMessageDeleted(messageId) {
    delete pendingCaptures[messageId];
}

function onChatChanged() {
    for (const key of Object.keys(pendingCaptures)) delete pendingCaptures[key];
}
