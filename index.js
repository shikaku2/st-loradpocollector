import { extension_settings } from '../../../extensions.js';
import { EXT_NAME } from './state.js';
import { initCapture } from './capture.js';
import { initUI } from './ui.js';

const defaultSettings = {
    autoExportEnabled: false,
    autoExportUrl: 'http://localhost:5678',
};

jQuery(async () => {
    extension_settings[EXT_NAME] = Object.assign({}, defaultSettings, extension_settings[EXT_NAME]);

    initUI();
    initCapture();

    if (extension_settings[EXT_NAME].autoExportEnabled) {
        const { initAutoExport } = await import('./autoexport.js');
        initAutoExport();
    }

    console.log('[DPO Collector] Loaded');
});
