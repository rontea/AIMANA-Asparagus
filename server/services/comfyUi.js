import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import WebSocket from 'ws';
import { attachQwenReferences, clearQwenReferences, ComfyError, checkpointWorkflow, loadQwenStarter, loadStarter, prepareWorkflow } from './comfyWorkflow.js';

export function validateComfyOrigin(value, status = 400) {
    const address = typeof value === 'string' ? value.trim() : '';
    const message = 'Enter a ComfyUI HTTP or HTTPS origin without credentials, a path, a query, or a fragment.';
    let url;
    try { url = new URL(address); }
    catch { throw new ComfyError(message, status); }
    if (!/^https?:\/\/[^/]+\/?$/i.test(address) || /[\s\\?#@]/.test(address) || !url.hostname ||
        url.username || url.password || url.pathname !== '/') {
        throw new ComfyError(message, status);
    }
    return url.origin;
}

// The environment supplies the fallback when an administrator has not saved a connection.
export function comfyBaseUrl() {
    const configuredUrl = process.env.COMFYUI_URL?.trim();
    if (configuredUrl) {
        return validateComfyOrigin(configuredUrl, 503);
    }

    const port = process.env.COMFYUI_PORT || '8188';
    if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        throw new ComfyError('Set COMFYUI_PORT to a valid local port.', 503);
    }
    return 'http://127.0.0.1:' + port;
}

async function request(origin, path, options = {}) {
    let response;
    try {
        response = await fetch(origin + path, {
            ...options, redirect: 'error', signal: AbortSignal.timeout(15000)
        });
    } catch {
        throw new ComfyError('Cannot reach ComfyUI. Check its server URL in Configure Intelligence and confirm ComfyUI is running.', 503);
    }
    if (!response.ok) {
        await response.body?.cancel();
        throw new ComfyError(path === '/prompt'
            ? 'ComfyUI rejected the workflow. Check its model files, nodes and connections.'
            : 'ComfyUI could not complete the requested operation.', 502);
    }
    return response;
}

const getJson = async (origin, path) => (await request(origin, path)).json();

const basename = name => name.split(/[\\/]/).pop();

function findModelFile(names, candidates) {
    for (const candidate of candidates) {
        if (names.includes(candidate)) return candidate;
        const matches = names.filter(name => basename(name) === candidate);
        if (matches.length === 1) return matches[0];
    }
    return null;
}

export async function discoverLocalModels(origin = comfyBaseUrl()) {
    const folders = ['checkpoints', 'diffusion_models', 'text_encoders', 'vae'];
    const [checkpoints, models, encoders, vaes] = await Promise.all(folders.map(async folder => {
        const names = await getJson(origin, '/models/' + folder);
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
        ? await getJson(origin, '/object_info/TextEncodeQwenImage21') : {};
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
const maxReferenceBytes = 4 * 1024 * 1024;
const referenceSignatures = {
    png: bytes => bytes.subarray(0, 8).equals(pngSignature),
    jpeg: bytes => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
    webp: bytes => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
};

function readReferences(values) {
    if (values === undefined) return [];
    if (!Array.isArray(values) || values.length > 10) throw new ComfyError('Attach up to 10 reference images.');
    const references = values.map(value => {
        if (typeof value !== 'string' || value.length > Math.ceil(maxReferenceBytes / 3) * 4 + 32) {
            throw new ComfyError('Each reference image must be a PNG, JPEG, or WebP up to 4 MB.');
        }
        const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
        const bytes = match && Buffer.from(match[2], 'base64');
        if (!bytes || bytes.length > maxReferenceBytes || !referenceSignatures[match[1]](bytes)) {
            throw new ComfyError('Each reference image must be a PNG, JPEG, or WebP up to 4 MB.');
        }
        return { bytes, format: match[1] };
    });
    if (references.reduce((total, entry) => total + entry.bytes.length, 0) > 20 * 1024 * 1024) {
        throw new ComfyError('Reference images may total up to 20 MB per run.');
    }
    return references;
}

async function uploadReference(origin, { bytes, format }) {
    const name = 'aimana-' + createHash('sha256').update(bytes).digest('hex') + '.' + format;
    const subfolder = 'aimana-references';
    const form = new FormData();
    form.set('image', new Blob([bytes], { type: 'image/' + format }), name);
    form.set('type', 'temp');
    form.set('subfolder', subfolder);
    const response = await request(origin, '/upload/image', { method: 'POST', body: form });
    const uploaded = await response.json();
    if (uploaded.name !== name || uploaded.type !== 'temp' || uploaded.subfolder !== subfolder) {
        throw new ComfyError('ComfyUI did not confirm the temporary reference upload.', 502);
    }
    return subfolder + '/' + name;
}

const maxImageFrameBytes = 32 * 1024 * 1024 + 8;
const websocketError = () => new ComfyError('Could not connect to the ComfyUI image stream. Check that the backend can reach the ComfyUI WebSocket endpoint.', 503);

function openImageSocket(origin, clientId) {
    const url = new URL('/ws', origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('clientId', clientId);
    return new WebSocket(url, { handshakeTimeout: 15000, maxPayload: maxImageFrameBytes, perMessageDeflate: false });
}

export async function checkComfyConnection(origin) {
    const [stats, nodes] = await Promise.all([
        getJson(origin, '/system_stats'), getJson(origin, '/object_info/SaveImageWebsocket')
    ]);
    if (!stats?.system || typeof stats.system !== 'object') throw new ComfyError('This address did not return ComfyUI system information.', 502);
    if (!nodes?.SaveImageWebsocket) throw new ComfyError('ComfyUI responded. Enable its Save Image (Websocket) node before generating images.', 503);
    const socket = openImageSocket(origin, randomUUID());
    socket.on('error', () => {});
    try { await once(socket, 'open'); }
    catch { throw websocketError(); }
    finally { socket.terminate(); }
    return { version: typeof stats.system.comfyui_version === 'string' ? stats.system.comfyui_version : null };
}

function receiveImage(socket, outputId, signal) {
    return new Promise((resolve, reject) => {
        let outputPromptId;
        let image;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        socket.once('close', () => reject(websocketError()));
        socket.on('error', error => reject(error.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH'
            ? new ComfyError('The output image exceeds 32 MB.', 502)
            : websocketError()));
        socket.on('message', (frame, binary) => {
            if (binary) {
                // ComfyUI prefixes preview messages with event type (1) and image format (2 for PNG).
                if (outputPromptId && !image && frame.length >= 16 &&
                    frame.readUInt32BE(0) === 1 && frame.readUInt32BE(4) === 2 &&
                    frame.subarray(8, 16).equals(pngSignature)) {
                    image = { png: frame.subarray(8), promptId: outputPromptId };
                }
                return;
            }
            let event;
            try { event = JSON.parse(frame.toString()); }
            catch { return; }
            const data = event?.data;
            if (typeof data?.prompt_id !== 'string') return;
            if (event.type === 'execution_error' || event.type === 'execution_interrupted') {
                reject(new ComfyError('ComfyUI could not generate the image. Check the job in its queue history.', 502));
            } else if (event.type === 'executing') {
                outputPromptId = data.node === outputId ? data.prompt_id : undefined;
                if (data.node !== null) return;
                if (image?.promptId === data.prompt_id) resolve(image);
                else reject(new ComfyError('The workflow finished without streaming a PNG to AIMANA.', 502));
            }
        });
    });
}

export async function generateImage(graph, controls, signal, origin = comfyBaseUrl()) {
    const { workflow, outputId, settings, qwenReferenceTarget } = prepareWorkflow(graph, controls);
    const references = readReferences(controls.referenceImages);
    if (references.length && !qwenReferenceTarget) throw new ComfyError('The selected ComfyUI workflow does not accept reference images.');
    if (qwenReferenceTarget) clearQwenReferences(workflow, qwenReferenceTarget);
    signal?.throwIfAborted();
    const nodes = await getJson(origin, '/object_info/SaveImageWebsocket');
    if (!nodes?.SaveImageWebsocket) {
        throw new ComfyError('Enable the Save Image (Websocket) node in ComfyUI, then restart ComfyUI.', 503);
    }
    if (references.length) {
        const filenames = [];
        for (const reference of references) {
            signal?.throwIfAborted();
            filenames.push(await uploadReference(origin, reference));
        }
        attachQwenReferences(workflow, qwenReferenceTarget, filenames, controls.useCustomReferenceSize === true);
        settings.referenceImageCount = filenames.length;
    }
    signal?.throwIfAborted();
    const clientId = randomUUID();
    const socket = openImageSocket(origin, clientId);
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => {
        controller.abort(new ComfyError('ComfyUI did not finish within 15 minutes. Check its queue before retrying.', 504));
    }, 15 * 60_000);
    const image = receiveImage(socket, outputId, controller.signal);
    // A fast render or socket failure can arrive before the HTTP queue response.
    void image.catch(() => {});
    try {
        try { await once(socket, 'open', { signal: controller.signal }); }
        catch { throw controller.signal.reason ?? websocketError(); }
        const queued = await request(origin, '/prompt', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: workflow, client_id: clientId })
        });
        const { prompt_id: promptId } = await queued.json();
        if (typeof promptId !== 'string' || !/^[\w-]{1,128}$/.test(promptId)) throw new ComfyError('ComfyUI did not return a job ID.', 502);
        const result = await image;
        controller.signal.throwIfAborted();
        if (result.promptId !== promptId) throw new ComfyError('ComfyUI streamed an image for a different job.', 502);
        if (references.length && result.png.length >= 24) {
            settings.width = result.png.readUInt32BE(16);
            settings.height = result.png.readUInt32BE(20);
        }
        return { png: result.png, promptId, settings };
    } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
        socket.terminate();
    }
}
