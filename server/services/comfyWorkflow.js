import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';

export class ComfyError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

// The order is the output socket order in public/comfyui/aimana_input.py.
const sockets = ['positive', 'negative', 'seed', 'width', 'height', 'steps', 'cfg'];
const supportedNodes = new Set([
    'AimanaInput', 'CheckpointLoaderSimple', 'UNETLoader', 'CLIPLoader', 'VAELoader',
    'ModelSamplingAuraFlow', 'CLIPTextEncode', 'ConditioningZeroOut', 'EmptyLatentImage',
    'EmptySD3LatentImage', 'KSampler', 'VAEDecode', 'SaveImage', 'TextEncodeQwenImage21'
]);
const bindingTargets = [
    ['CLIPTextEncode.text', 'TextEncodeQwenImage21.prompt'],
    ['CLIPTextEncode.text', 'TextEncodeQwenImage21.negative_prompt'], ['KSampler.seed'],
    ['EmptyLatentImage.width', 'EmptySD3LatentImage.width'],
    ['EmptyLatentImage.height', 'EmptySD3LatentImage.height'], ['KSampler.steps'], ['KSampler.cfg']
];

const isQwenImageSlot = (key) => /^images\.image_(?:[1-9]|1[0-6])$/.test(key);
const isQwenReferenceInput = (key) => key === 'images' || key.startsWith('images.');

export function inspectWorkflow(graph) {
    if (!graph || typeof graph !== 'object' || Array.isArray(graph) || graph.nodes) {
        throw new ComfyError('Export the workflow from ComfyUI in API format.');
    }
    const nodes = Object.entries(graph);
    if (!nodes.length || nodes.length > 128) throw new ComfyError('Use a text-to-image workflow with up to 128 nodes.');
    for (const [id, node] of nodes) {
        if (!/^\d+$/.test(id) || !supportedNodes.has(node?.class_type) || !node.inputs || typeof node.inputs !== 'object' || Array.isArray(node.inputs)) {
            throw new ComfyError('This workflow contains a node outside the supported local text-to-image nodes.');
        }
    }
    const findOne = (type) => {
        const matches = nodes.filter(([, node]) => node.class_type === type);
        if (matches.length !== 1) throw new ComfyError('Connect exactly one ' + type + ' node in the workflow.');
        return matches[0][0];
    };
    const inputId = findOne('AimanaInput');
    const outputId = findOne('SaveImage');
    const used = new Set();
    const visited = new Set();
    const visiting = new Set();
    function visit(id) {
        if (visited.has(id)) return;
        if (visiting.has(id)) throw new ComfyError('The workflow contains a cycle.');
        visiting.add(id);
        const node = graph[id];
        for (const [key, value] of Object.entries(node.inputs)) {
            if (!Array.isArray(value)) continue;
            const [source, index] = value;
            if (value.length !== 2 || typeof source !== 'string' || !Object.hasOwn(graph, source) || !Number.isInteger(index) || index < 0) {
                throw new ComfyError('The workflow contains an invalid connection.');
            }
            if (source === inputId) {
                if (!bindingTargets[index]?.includes(node.class_type + '.' + key)) throw new ComfyError('Connect each AIMANA output to its matching workflow control.');
                used.add(sockets[index]);
            }
            visit(source);
        }
        visiting.delete(id);
        visited.add(id);
    }
    visit(outputId);
    if (!used.has('positive')) throw new ComfyError('Connect the AIMANA positive prompt to the generation path ending at Save Image.');
    const decodeId = graph[outputId].inputs.images?.[0];
    const decoder = graph[decodeId];
    const samplerId = decoder?.inputs.samples?.[0];
    const sampler = graph[samplerId];
    const encoderId = sampler?.inputs.positive?.[0];
    const encoder = graph[encoderId];
    const qwenImageInputs = encoder?.class_type === 'TextEncodeQwenImage21'
        ? Object.keys(encoder.inputs).filter(isQwenReferenceInput)
        : [];
    const qwenReferenceTarget = decoder?.class_type === 'VAEDecode' && sampler?.class_type === 'KSampler' &&
        encoder?.class_type === 'TextEncodeQwenImage21' && sampler.inputs.positive[1] === 0 &&
        sampler.inputs.negative?.[0] === encoderId && sampler.inputs.negative[1] === 1 && Array.isArray(decoder.inputs.vae) &&
        qwenImageInputs.every(key => key === 'images' || isQwenImageSlot(key))
        ? { encoderId, samplerId, vae: decoder.inputs.vae }
        : null;
    return { inputId, outputId, used, visited, qwenReferenceTarget, defaults: graph[inputId].inputs };
}

function number(value, min, max, field, step = 0) {
    const n = Number(value);
    if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' ||
        !Number.isFinite(n) || n < min || n > max || (step && n % step !== 0)) {
        throw new ComfyError('Invalid ' + field + '. Expected ' + min + ' to ' + max + (step > 1 ? ' in multiples of ' + step : '') + '.');
    }
    return n;
}

export function prepareWorkflow(graph, request) {
    const { inputId, outputId, defaults, visited, used, qwenReferenceTarget } = inspectWorkflow(graph);
    const { prompt, negativePrompt = '' } = request;
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 16000 ||
        typeof negativePrompt !== 'string' || negativePrompt.length > 16000) {
        throw new ComfyError('Enter a positive prompt and keep each prompt under 16,001 characters.');
    }
    const values = {
        positive: prompt, negative: negativePrompt,
        seed: number(request.seed ?? randomInt(2 ** 32), 0, Number.MAX_SAFE_INTEGER, 'seed', 1),
        width: number(request.width ?? defaults.width ?? 1024, 64, 2048, 'width', 16),
        height: number(request.height ?? defaults.height ?? 1024, 64, 2048, 'height', 16),
        steps: number(request.steps ?? defaults.steps ?? 8, 1, 100, 'steps', 1),
        cfg: number(request.cfg ?? defaults.cfg ?? 1, 0, 30, 'guidance')
    };
    const workflow = {};
    for (const id of visited) {
        if (id === inputId) continue;
        const { class_type, inputs } = graph[id];
        const resolved = {};
        for (const [key, value] of Object.entries(inputs)) {
            resolved[key] = Array.isArray(value) && value[0] === inputId ? values[sockets[value[1]]] : value;
        }
        if (id === outputId) {
            workflow[id] = { class_type: 'SaveImageWebsocket', inputs: { images: resolved.images } };
            continue;
        }
        if (['EmptySD3LatentImage', 'EmptyLatentImage'].includes(class_type)) resolved.batch_size = 1;
        workflow[id] = { class_type, inputs: resolved };
    }
    const settings = Object.fromEntries([...used].filter(k => !['positive', 'negative'].includes(k)).map(k => [k, values[k]]));
    return { workflow, outputId, settings, qwenReferenceTarget };
}

// Clear any imported Qwen slots so the AIMANA toggle controls every run.
export function clearQwenReferences(workflow, target) {
    const encoderInputs = workflow[target.encoderId].inputs;
    for (const key of Object.keys(encoderInputs)) {
        if (isQwenReferenceInput(key)) delete encoderInputs[key];
    }
}

// Only attach server-generated temp filenames to the native Qwen encoder.
export function attachQwenReferences(workflow, target, filenames, useCustomSize) {
    const encoderInputs = workflow[target.encoderId].inputs;
    clearQwenReferences(workflow, target);
    encoderInputs.vae = target.vae;
    let nextId = 1;
    filenames.forEach((filename, index) => {
        while (Object.hasOwn(workflow, nextId)) nextId++;
        const id = String(nextId++);
        workflow[id] = { class_type: 'LoadImage', inputs: { image: filename + ' [temp]' } };
        encoderInputs[`images.image_${index + 1}`] = [id, 0];
    });
    if (!useCustomSize) workflow[target.samplerId].inputs.latent_image = [target.encoderId, 2];
}

export const loadStarter = async () => JSON.parse(await readFile(new URL('../../public/comfyui/z-image-turbo.api.json', import.meta.url), 'utf8'));
export const loadQwenStarter = async () => JSON.parse(await readFile(new URL('../../public/comfyui/qwen-image-2.1.api.json', import.meta.url), 'utf8'));

export function checkpointWorkflow(starter, checkpoint) {
    const graph = structuredClone(starter);
    graph['1'].inputs.steps = 20;
    graph['1'].inputs.cfg = 7;
    graph['2'] = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } };
    delete graph['3'];
    delete graph['4'];
    delete graph['5'];
    for (const id of ['6', '7']) graph[id].inputs.clip = ['2', 1];
    graph['8'].class_type = 'EmptyLatentImage';
    Object.assign(graph['9'].inputs, { model: ['2', 0], sampler_name: 'euler', scheduler: 'normal' });
    graph['10'].inputs.vae = ['2', 2];
    return graph;
}
