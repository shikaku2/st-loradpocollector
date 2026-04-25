// Shared state module — imported by both capture.js and ui.js to avoid a circular dependency.

export const EXT_NAME = 'dpo-collector';

// ── Text cleaning ────────────────────────────────────────────────────────────
// Covers EOS tokens that models/tokenizers leak into generated text.
const EOS_RE = /<\/s>|<\|endoftext\|>|<\|im_end\|>|<\|eot_id\|>|<\|end_of_text\|>|<\|end\|>|<eos>|<\|EOT\|>/gi;
// ST time-awareness and similar automatic injections that appear in mes text.
const INJECTED_NOTE_RE = /\[System note:[^\]]*\]/gi;

export function cleanText(str) {
    return String(str ?? '')
        .replace(EOS_RE, '')
        .replace(INJECTED_NOTE_RE, '')
        .replace(/\n{3,}/g, '\n\n') // collapse runs of blank lines left by stripping
        .trim();
}

export function cleanPair(pair) {
    return {
        ...pair,
        prompt:   cleanText(pair.prompt),
        chosen:   cleanText(pair.chosen),
        rejected: cleanText(pair.rejected),
    };
}

export const pendingCaptures = {};

// Serializes a pair record to a JSONL line. Used by both export.js and autoexport.js.
export function toDPORecord(p) {
    return JSON.stringify({ prompt: p.prompt, chosen: p.chosen, rejected: p.rejected });
}

// Serializes a pair record to a LoRA SFT JSONL line (prompt + chosen completion only).
export function toLoraRecord(p) {
    return JSON.stringify({ prompt: p.prompt, completion: p.chosen });
}

export function buildPrompt(messageId) {
    const ctx = SillyTavern.getContext();
    const charDef = ctx.characters?.[ctx.characterId];
    const sysprompt = charDef?.system_prompt || charDef?.description || '';
    const turns = ctx.chat
        .slice(0, messageId)
        .map(m => `${m.is_user ? 'USER' : m.name}: ${m.mes}`)
        .join('\n');
    return sysprompt ? `SYSTEM: ${sysprompt}\n${turns}` : turns;
}

// Returns the swipe array for a message, falling back to a single-element array.
export function getSwipes(msg) {
    return msg.swipes?.length ? msg.swipes : [msg.mes];
}
