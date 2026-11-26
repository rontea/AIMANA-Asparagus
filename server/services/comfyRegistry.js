import { createHash } from 'node:crypto';
import { dbAll, dbRun, withTransaction } from '../db.js';
import { ComfyError, inspectWorkflow } from './comfyWorkflow.js';
import { discoverLocalModels } from './comfyUi.js';

const workflowId = (key, source) => 'comfyui-' + source + '-' + createHash('sha256').update(key).digest('hex').slice(0, 24);

export async function registerWorkflow({ key, label, graph }, source) {
    const { used, defaults, qwenReferenceTarget } = inspectWorkflow(graph);
    const id = workflowId(key, source);
    const features = {
        showDimensions: used.has('width') && used.has('height'), showSeed: used.has('seed'),
        showNegativePrompt: used.has('negative'), showEnhancements: false, showNologo: false,
        showImageInput: Boolean(qwenReferenceTarget), showVideoRatio: false, showSampling: false, showGuidance: false
    };
    const ui = [
        { socket: 'steps', key: 'comfySteps', label: 'Steps', type: 'slider', min: 1, max: 100, step: 1, default: defaults.steps ?? 8 },
        { socket: 'cfg', key: 'comfyCfg', label: 'Guidance (CFG)', type: 'slider', min: 0, max: 30, step: 0.1, default: defaults.cfg ?? 1 }
    ].filter(param => used.has(param.socket));
    const config = JSON.stringify({ workflow: graph, supportedRatios: ['1:1', '3:4', '4:3', '9:16', '16:9'] });
    const result = await dbRun(`INSERT INTO custom_engines
        (id, label, description, provider, category, upstreamId, iconName, efficiencyTier, capabilities, featuresJson, uiConfigJson, configJson)
        VALUES (?, ?, 'Generate an image with local ComfyUI.', 'comfyui', 'Visual', ?, 'Cpu', 'Local', 'image,text', ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET label=excluded.label, featuresJson=excluded.featuresJson,
            uiConfigJson=excluded.uiConfigJson, configJson=excluded.configJson,
            isTested=CASE WHEN custom_engines.configJson=excluded.configJson THEN custom_engines.isTested ELSE 0 END
        WHERE custom_engines.provider='comfyui'`, [id, label, key, JSON.stringify(features), JSON.stringify(ui), config]);
    if (!result.changes) throw new ComfyError('The registry ID is already in use.', 409);
    return id;
}

export async function localModelInventory(origin) {
    const entries = await discoverLocalModels(origin);
    const rows = await dbAll("SELECT id FROM custom_engines WHERE provider='comfyui'");
    const registered = new Set(rows.map(row => row.id));
    return entries.map(({ file, folder, label, workflow, detail }) => {
        const id = workflow ? workflowId(workflow.key, 'local') : null;
        return { file, folder, label, registered: registered.has(id), supported: Boolean(workflow), detail: detail || '' };
    });
}

export async function syncLocalModels(origin) {
    const entries = await discoverLocalModels(origin);
    const workflows = entries.map(entry => entry.workflow).filter(Boolean);
    await withTransaction(async () => {
        const ids = [];
        for (const workflow of workflows) ids.push(await registerWorkflow(workflow, 'local'));
        const placeholders = ids.map(() => '?').join(',');
        await dbRun("DELETE FROM custom_engines WHERE provider='comfyui' AND id LIKE 'comfyui-local-%'" +
            (ids.length ? ' AND id NOT IN (' + placeholders + ')' : ''), ids);
    });
    return { count: workflows.length };
}
