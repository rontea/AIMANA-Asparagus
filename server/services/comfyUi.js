import { setTimeout as delay } from 'node:timers/promises';
import { ComfyError, checkpointWorkflow, loadQwenStarter, loadStarter, prepareWorkflow } from './comfyWorkflow.js';

// Connection targets come from server configuration; clients cannot select a host or redirect.
function comfyBaseUrl() {
    const configuredUrl = process.env.COMFYUI_URL?.trim();
    if (configuredUrl) {
        let url;
        try {
            url = new URL(configuredUrl);
        } catch {
            throw new ComfyError('Set COMFYUI_URL to a valid ComfyUI HTTP or HTTPS origin.', 503);
        }
        if (!['http:', 'https:'].includes(url.protocol) || !url.hostname ||
            url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
            throw new ComfyError('Set COMFYUI_URL to a ComfyUI HTTP or HTTPS origin without credentials or a path.', 503);
        }
        return url.origin;
    }

    const port = process.env.COMFYUI_PORT || '8188';
    if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        throw new ComfyError('Set COMFYUI_PORT to a valid local port.', 503);
    }
    return 'http://127.0.0.1:' + port;
}

async function request(path, options = {}) {
    const baseUrl = comfyBaseUrl();
    let response;
    try {
        response = await fetch(baseUrl + path, {
            ...options, redirect: 'error', signal: AbortSignal.timeout(15000)
        });
    } catch {
        throw new ComfyError('Cannot reach local ComfyUI. Check that it is running on port ' + port + '.', 503);
    }
    if (!response.ok) {
        await response.body?.cancel();
        throw new ComfyError(path === '/prompt'
            ? 'ComfyUI rejected the workflow. Check its model files, nodes and connections.'
            : 'ComfyUI could not complete the requested operation.', 502);
    }
    return response;
}

const getJson = async path => (await request(path)).json();

const basename = name => name.split(/[\\/]/).pop();

function findModelFile(names, candidates) {
    for (const candidate of candidates) {
        if (names.includes(candidate)) return candidate;
        const matches = names.filter(name => basename(name) === candidate);
        if (matches.length === 1) return matches[0];
    }
    return null;
}

export async function discoverLocalModels() {
    const folders = ['checkpoints', 'diffusion_models', 'text_encoders', 'vae'];
    const [checkpoints, models, encoders, vaes] = await Promise.all(folders.map(async folder => {
        const names = await getJson('/models/' + folder);
        if (!Array.isArray(names) || !names.every(name => typeof name === 'string')) {
            throw new ComfyError('ComfyUI returned an invalid model list.', 502);
        }
        return names;
    }));
    const [starter, qwen] = await Promise.all([loadStarter(), loadQwenStarter()]);
    const entries = checkpoints.map(name => ({
        file: name, folder: 'checkpoints', label: name,
        workflow: { key: 'checkpoint/' + name, label: name, graph: checkpointWorkflow(starter, name) }
    }));
    const qwenFiles = ['qwen_image_2.1_int8_convrot.safetensors', 'qwen_image_2.1_bf16.safetensors'];
    const qwenNodes = models.some(name => qwenFiles.includes(basename(name)))
        ? await getJson('/object_info/TextEncodeQwenImage21') : {};
    for (const file of models) {
        const isQwen = qwenFiles.includes(basename(file));
        const isZ = basename(file) === starter['2'].inputs.unet_name;
        if (!isQwen && !isZ) {
            entries.push({ file, folder: 'diffusion_models', label: basename(file), detail: 'No bundled workflow' });
            continue;
        }
        const graph = structuredClone(isQwen ? qwen : starter);
        const clipName = graph['3'].inputs.clip_name;
        const vaeName = graph['4'].inputs.vae_name;
        const clip = findModelFile(encoders, isQwen ? [clipName, 'qwen3vl_8b_bf16.safetensors'] : [clipName]);
        const vae = findModelFile(vaes, [vaeName]);
        const missing = [];
        if (!clip) missing.push(clipName);
        if (!vae) missing.push(vaeName);
        if (isQwen && !qwenNodes.TextEncodeQwenImage21) missing.push('TextEncodeQwenImage21 node');
        const label = isQwen ? 'Qwen Image 2.1 (' + (basename(file).includes('int8') ? 'INT8' : 'BF16') + ')' : 'Z-Image Turbo';
        const entry = { file, folder: 'diffusion_models', label };
        if (missing.length) {
            entry.detail = 'Missing ' + missing.join(', ');
        } else {
            graph['2'].inputs.unet_name = file;
            graph['3'].inputs.clip_name = clip;
            graph['4'].inputs.vae_name = vae;
            // Preserve the original Z-Image registry ID and existing archive references.
            const key = isZ && file === starter['2'].inputs.unet_name ? 'z-image-turbo' : 'diffusion_models/' + file;
            entry.workflow = { key, label, graph };
        }
        entries.push(entry);
    }
    return entries;
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
async function fetchOutput(image) {
    if (image?.type !== 'output' || typeof image.filename !== 'string' || !/^[^/\\:]+\.png$/i.test(image.filename) || image.subfolder) {
        throw new ComfyError('ComfyUI returned an unexpected output file.', 502);
    }
    const params = new URLSearchParams({ filename: image.filename, type: 'output' });
    const response = await request('/view?' + params);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) throw new ComfyError('The output image exceeds 32 MB.', 502);
        chunks.push(chunk);
    }
    const png = Buffer.concat(chunks);
    if (!png.subarray(0, 8).equals(pngSignature)) throw new ComfyError('ComfyUI returned an invalid PNG.', 502);
    return png;
}

export async function generateImage(graph, controls, signal) {
    const { workflow, outputId, settings } = prepareWorkflow(graph, controls);
    const queued = await request('/prompt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow })
    });
    const { prompt_id: promptId } = await queued.json();
    if (typeof promptId !== 'string' || !/^[\w-]{1,128}$/.test(promptId)) throw new ComfyError('ComfyUI did not return a job ID.', 502);
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
        signal?.throwIfAborted();
        const history = await getJson('/history/' + promptId);
        const job = history[promptId];
        if (job?.status?.status_str === 'error') throw new ComfyError('ComfyUI could not generate the image. Check the job in its queue history.', 502);
        const image = job?.outputs?.[outputId]?.images?.[0];
        if (image) return { png: await fetchOutput(image), promptId, settings };
        if (job?.status?.completed) throw new ComfyError('The workflow finished without a Save Image result.', 502);
        await delay(1000, undefined, { signal });
    }
    throw new ComfyError('ComfyUI did not finish within 15 minutes. Check its queue before retrying.', 504);
}
