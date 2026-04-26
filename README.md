# DPO Collector

A [SillyTavern](https://github.com/SillyTavern/SillyTavern) extension that passively captures DPO (Direct Preference Optimization) and/or LoRA training pairs from natural user behavior — no manual labeling required. Every accepted message that differs from the original model output becomes a training pair automatically.

## Quick Install

1. In SillyTavern, open **Extensions → Install extension**
2. Paste this URL: https://github.com/shikaku2/st-loradpocollector

## Features

- **Passive capture** — collects training pairs in the background from normal chat activity; nothing extra to do
- **Edit capture** — when you edit a model response and save, the original output becomes `rejected` and your edit becomes `chosen`
- **Swipe capture** — when you swipe through generations and accept one, all discarded swipes become `rejected` against your accepted swipe
- **Fan-out pairs** — multiple swipes produce multiple training pairs from a single interaction (swipe 1 vs chosen, swipe 2 vs chosen, etc.)
- **Merge modal** — a Merge button on assistant messages lets you hand-compose a `chosen` from parts of multiple swipes
- **History scan** — retroactively mine past chats for swipe pairs; set a day window (or 0 for all), click Scan, and it imports every multi-swipe message it hasn't seen before (re-scanning is safe — duplicates are skipped)
- **Daily JSONL storage** — pairs are stored in IndexedDB (locally in your browser), organized by date, and persist across sessions
- **Export DPO as .gz** — download any day's pairs (or all data) as a compressed DPO JSONL file (`prompt/chosen/rejected`)
- **Export LoRA as .gz** — export the same data as a supervised fine-tuning JSONL (`prompt/completion`) using only the accepted responses, ready to drop into Unsloth or axolotl

## Installation

1. In SillyTavern, open **Extensions → Install extension**
2. Paste the repo URL and click Install

Or manually clone into your ST extensions folder:

```bash
cd SillyTavern/public/scripts/extensions/third-party
git clone https://github.com/shikaku2/st-dpocollector
```

Then reload SillyTavern.

## What Gets Captured

Every DPO pair is a triple: `{ prompt, rejected, chosen }`.

| Interaction | rejected | chosen |
|---|---|---|
| Edit + accept | original model output (all swipes) | your edited text |
| Swipe + accept | all discarded swipes | the accepted swipe |
| Merge + accept | all pre-merge swipes | your merged result |
| Accept unchanged | — | skipped, no signal |

The `prompt` field includes the full conversation context up to (but not including) the captured assistant turn, with the system prompt prepended.

## Data Format

Each record in the exported JSONL:

```json
{
  "prompt": "SYSTEM: ...\nUSER: ...\nAssistant: ...",
  "rejected": "original model output",
  "chosen": "accepted or edited output",
  "source": "edit_fanout|swipe_fanout|merge|scan_swipe",
  "ts": "2025-07-21T14:32:00.000Z",
  "char": "Alastor",
  "chat_id": "jade_alastor_20250721"
}
```

The `prompt/chosen/rejected` column format is compatible with Unsloth's DPO trainer without a chat template wrapper.

### LoRA SFT format

The LoRA export uses only the `chosen` side of each pair:

```json
{"prompt": "SYSTEM: ...\nUSER: ...\nAssistant: ...", "completion": "accepted response"}
```

Compatible with Unsloth (`train_on_completions`), axolotl (`completion` format), and any trainer that accepts `prompt`/`completion` columns.

## UI Panel

The extension adds a panel under **Extensions → DPO Collector** showing:

- Live pair count for today and total
- Per-date list with pair counts, **Export DPO .gz** and **Export LoRA .gz** buttons per row
- **Export All DPO (.gz)** — all pairs across all dates as a single compressed DPO JSONL
- **Export All LoRA (.gz)** — same data serialized as SFT pairs
- **Scan History** — set a day window (0 = all time) and click to retroactively import swipe pairs from past chats; progress is shown inline and re-scans are safe
- **Clear All Data** — wipes the local IndexedDB (irreversible)

## Requirements

- SillyTavern 1.12.0 or later
- Chromium-based browser or the SillyTavern desktop app (export uses the native `CompressionStream` API)
