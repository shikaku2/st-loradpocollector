import { extension_settings } from '../../../extensions.js';
import { saveSettingsDebounced } from '../../../../script.js';
import { eventSource, event_types } from '../../../events.js';
import { Popup, POPUP_TYPE, POPUP_RESULT } from '../../../popup.js';
import { getDateCounts, getTotalCount, clearAllPairs, writePair } from './storage.js';
import { exportDateAsGz, exportAllAsGz, exportDateAsLoraGz, exportAllAsLoraGz } from './export.js';
import { scanHistory } from './scan.js';
import { EXT_NAME, pendingCaptures, buildPrompt, getSwipes } from './state.js';

// Holds the dynamically-loaded autoexport module once enabled.
let autoExportMod = null;

async function setAutoExport(enabled) {
    if (enabled) {
        if (!autoExportMod) autoExportMod = await import('./autoexport.js');
        autoExportMod.initAutoExport();
    } else {
        autoExportMod?.destroyAutoExport();
    }
}

let _badgeTimer = null;
export function updateBadgeCount() {
    clearTimeout(_badgeTimer);
    _badgeTimer = setTimeout(() => {
        getTotalCount().then(count => {
            const badge = document.getElementById('dpo-badge');
            if (badge) badge.textContent = count;
        });
    }, 300);
}

export async function renderDateList() {
    const counts = await getDateCounts(); // single index scan
    const list = document.getElementById('dpo-date-list');
    if (!list) return;

    if (!counts.size) {
        list.innerHTML = '<div class="dpo-empty">No pairs captured yet.</div>';
        return;
    }

    const dates = [...counts.keys()].sort().reverse();
    list.innerHTML = dates.map(date => {
        const count = counts.get(date);
        return `
            <div class="dpo-date-row">
                <span class="dpo-date">${date}</span>
                <span class="dpo-count">${count} pair${count !== 1 ? 's' : ''}</span>
                <button class="dpo-export-date menu_button" data-date="${date}">Export DPO .gz</button>
                <button class="dpo-export-lora menu_button" data-date="${date}">Export LoRA .gz</button>
            </div>`;
    }).join('');

    list.querySelectorAll('.dpo-export-date').forEach(btn => {
        btn.addEventListener('click', () => exportDateAsGz(btn.dataset.date));
    });
    list.querySelectorAll('.dpo-export-lora').forEach(btn => {
        btn.addEventListener('click', () => exportDateAsLoraGz(btn.dataset.date));
    });
}

async function updateStats() {
    const counts = await getDateCounts();
    const today = new Date().toISOString().slice(0, 10);
    const todayCount = counts.get(today) ?? 0;
    const total = [...counts.values()].reduce((a, b) => a + b, 0);

    const stats = document.getElementById('dpo-stats');
    if (stats) stats.textContent = `Today: ${todayCount} pairs | Total: ${total} pairs`;
    const badge = document.getElementById('dpo-badge');
    if (badge) badge.textContent = total;
}

export function initUI() {
    const panelHtml = `
        <div id="${EXT_NAME}-panel" class="dpo-panel">
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>DPO Collector</b>
                    <span id="dpo-badge" class="dpo-badge">0</span>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <div id="dpo-stats" class="dpo-stats">Loading…</div>
                    <div id="dpo-date-list" class="dpo-date-list"></div>
                    <hr>
                    <div class="dpo-actions">
                        <button id="dpo-export-all" class="menu_button">Export All DPO (.gz)</button>
                        <button id="dpo-export-all-lora" class="menu_button">Export All LoRA (.gz)</button>
                        <button id="dpo-refresh" class="menu_button">Refresh</button>
                        <button id="dpo-clear-all" class="menu_button dpo-danger">Clear All Data</button>
                    </div>
                    <hr>
                    <div class="dpo-scan-section">
                        <div class="dpo-scan-row">
                            <label class="dpo-days-label">Past days:</label>
                            <input id="dpo-scan-days" type="number" class="text_pole dpo-days-input"
                                min="0" placeholder="0 = all" value="7" />
                            <button id="dpo-scan-btn" class="menu_button">Scan History</button>
                        </div>
                        <div id="dpo-scan-status" class="dpo-scan-status" style="display:none;"></div>
                    </div>
                    <hr>
                    <div class="dpo-autoexport-section">
                        <label class="checkbox_label">
                            <input id="dpo-autoexport-enabled" type="checkbox" />
                            <span>Auto-export to LAN storage</span>
                        </label>
                        <div id="dpo-autoexport-url-row" class="dpo-url-row">
                            <input id="dpo-autoexport-url" type="text" class="text_pole"
                                placeholder="http://localhost:5678" />
                            <button id="dpo-test-connection" class="menu_button">Test</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;

    $('#extensions_settings').append(panelHtml);

    document.getElementById('dpo-export-all').addEventListener('click', () => exportAllAsGz());
    document.getElementById('dpo-export-all-lora').addEventListener('click', () => exportAllAsLoraGz());
    document.getElementById('dpo-refresh').addEventListener('click', () => {
        updateStats();
        renderDateList();
    });
    document.getElementById('dpo-scan-btn').addEventListener('click', async () => {
        const days = parseInt(document.getElementById('dpo-scan-days').value, 10);
        const scanDays = isNaN(days) || days < 0 ? 7 : days;
        const btn = document.getElementById('dpo-scan-btn');
        const status = document.getElementById('dpo-scan-status');

        btn.disabled = true;
        btn.textContent = 'Scanning…';
        status.style.display = '';
        status.textContent = 'Starting…';

        try {
            const { scanned, imported } = await scanHistory(scanDays, (cur, total, label) => {
                status.textContent = `[${cur}/${total}] ${label}`;
            });
            toastr.success(`Scanned ${scanned} chat${scanned !== 1 ? 's' : ''}, imported ${imported} new pair${imported !== 1 ? 's' : ''}`);
            status.textContent = `Done — ${imported} new pair${imported !== 1 ? 's' : ''} from ${scanned} chat${scanned !== 1 ? 's' : ''}`;
            updateStats();
            renderDateList();
            updateBadgeCount();
        } catch (err) {
            console.error('[DPO Collector] Scan error:', err);
            toastr.error('Scan failed — check console for details');
            status.textContent = 'Scan failed.';
        } finally {
            btn.disabled = false;
            btn.textContent = 'Scan History';
        }
    });

    document.getElementById('dpo-clear-all').addEventListener('click', async () => {
        const dlg = new Popup('Delete ALL captured DPO pairs? This cannot be undone.', POPUP_TYPE.CONFIRM);
        const result = await dlg.show();
        if (result === POPUP_RESULT.AFFIRMATIVE) {
            await clearAllPairs();
            toastr.success('All DPO pairs cleared');
            updateStats();
            renderDateList();
        }
    });

    // Autoexport settings
    const s = extension_settings[EXT_NAME];
    const enabledBox = document.getElementById('dpo-autoexport-enabled');
    const urlInput = document.getElementById('dpo-autoexport-url');
    const urlRow = document.getElementById('dpo-autoexport-url-row');

    enabledBox.checked = !!s.autoExportEnabled;
    urlInput.value = s.autoExportUrl || 'http://localhost:5678';
    urlRow.style.display = s.autoExportEnabled ? '' : 'none';

    enabledBox.addEventListener('change', async () => {
        const enabled = enabledBox.checked;
        extension_settings[EXT_NAME].autoExportEnabled = enabled;
        saveSettingsDebounced();
        urlRow.style.display = enabled ? '' : 'none';
        await setAutoExport(enabled);
    });

    urlInput.addEventListener('change', () => {
        extension_settings[EXT_NAME].autoExportUrl = urlInput.value.trim();
        saveSettingsDebounced();
        // No re-init needed — autoexport.js reads the URL live from extension_settings.
    });

    document.getElementById('dpo-test-connection').addEventListener('click', async () => {
        if (!autoExportMod) autoExportMod = await import('./autoexport.js');
        const ok = await autoExportMod.testConnection();
        if (ok) toastr.success('DPO Storage reachable');
        else toastr.error('Cannot reach DPO Storage server');
    });

    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, injectMergeButton);

    updateStats();
    renderDateList();
}

function injectMergeButton(messageId) {
    const el = document.querySelector(`.mes[mesid="${messageId}"]`);
    if (!el || el.querySelector('.dpo-merge-btn')) return;

    const ctx = SillyTavern.getContext();
    const msg = ctx.chat[messageId];
    if (!msg || msg.is_user) return;

    const buttonsContainer = el.querySelector('.mes_buttons');
    if (!buttonsContainer) return;

    const btn = document.createElement('div');
    btn.className = 'mes_button dpo-merge-btn fa-solid fa-code-merge interactable';
    btn.title = 'DPO Merge';
    btn.setAttribute('tabindex', '0');
    btn.addEventListener('click', () => openMergeModal(messageId));
    buttonsContainer.appendChild(btn);
}

export async function openMergeModal(messageId) {
    const ctx = SillyTavern.getContext();
    const msg = ctx.chat[messageId];
    const swipes = getSwipes(msg);

    const swipeBlocks = swipes.map((s, i) => `
        <div class="dpo-swipe-block">
            <div class="dpo-swipe-header">
                <span>Swipe ${i + 1}</span>
                <button class="menu_button dpo-copy-swipe" data-idx="${i}">Copy to composer</button>
            </div>
            <div class="dpo-swipe-text">${escapeHtml(s)}</div>
        </div>`).join('');

    const content = `
        <div class="dpo-merge-modal">
            <h3>Merge Swipes → DPO Pair</h3>
            <div class="dpo-swipes-container">${swipeBlocks}</div>
            <hr>
            <label><b>Final merged output:</b></label>
            <textarea id="dpo-merge-textarea" class="dpo-merge-textarea" rows="8" placeholder="Assemble the final merged text here…">${escapeHtml(msg.mes)}</textarea>
        </div>`;

    const dlg = new Popup(content, POPUP_TYPE.CONFIRM, '', {
        okButton: 'Save as DPO Pair', cancelButton: 'Cancel', wide: true, large: true,
    });

    setTimeout(() => {
        document.querySelectorAll('.dpo-copy-swipe').forEach(btn => {
            btn.addEventListener('click', () => {
                const ta = document.getElementById('dpo-merge-textarea');
                if (ta) ta.value = swipes[parseInt(btn.dataset.idx)];
            });
        });
    }, 0);

    const result = await dlg.show();
    if (result !== POPUP_RESULT.AFFIRMATIVE) return;

    const chosen = document.getElementById('dpo-merge-textarea')?.value?.trim();
    if (!chosen) return;

    const rejected = pendingCaptures[messageId]?.originalOutput ?? msg.mes;
    if (chosen === rejected) { toastr.warning('Merged output is identical — no pair saved'); return; }

    await writePair({ prompt: buildPrompt(messageId), rejected, chosen, source: 'merge', char: msg.name, chat_id: ctx.chatId });
    updateBadgeCount();

    ctx.chat[messageId].mes = chosen;
    if (ctx.chat[messageId].swipes) {
        ctx.chat[messageId].swipes[ctx.chat[messageId].swipe_id ?? 0] = chosen;
    }
    eventSource.emit(event_types.MESSAGE_EDITED, messageId);
    toastr.success('DPO merge pair saved');
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
