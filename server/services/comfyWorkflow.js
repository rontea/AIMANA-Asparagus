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
    return { inputId, outputId, used, visited, defaults: graph[inputId].inputs };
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
    const { inputId, outputId, defaults, visited, used } = inspectWorkflow(graph);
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
        if (class_type === 'SaveImage') resolved.filename_prefix = 'AIMANA';
        if (['EmptySD3LatentImage', 'EmptyLatentImage'].includes(class_type)) resolved.batch_size = 1;
        workflow[id] = { class_type, inputs: resolved };
    }
    const settings = Object.fromEntries([...used].filter(k => !['positive', 'negative'].includes(k)).map(k => [k, values[k]]));
    return { workflow, outputId, settings };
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
