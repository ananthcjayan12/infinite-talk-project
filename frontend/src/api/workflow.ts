/**
 * Convert ComfyUI UI workflow format to API format
 * UI format: { nodes: [...], links: [...] }
 * API format: { "node_id": { class_type: "...", inputs: {...} }, ... }
 */

interface UINode {
    id: number;
    type: string;
    inputs?: Array<{ name: string; link?: number; widget?: { name: string } }>;
    widgets_values?: unknown[];
}

interface UILink {
    0: number; // link_id
    1: number; // source_node_id
    2: number; // source_output_idx
    3: number; // target_node_id
    4: number; // target_input_idx
    5: string; // type
}

interface UIWorkflow {
    nodes: UINode[];
    links: UILink[];
}

interface APIWorkflow {
    [nodeId: string]: {
        class_type: string;
        inputs: Record<string, unknown>;
    };
}

// Widget value mappings for common node types
const WIDGET_MAPPINGS: Record<string, string[]> = {
    LoadImage: ['image', 'upload'],
    LoadAudio: ['audio', 'start_seconds', 'duration_seconds'],
    INTConstant: ['value'],
    WanVideoModelLoader: ['model', 'precision', 'fp8_transformer', 'attention', 'compile', 'attention_mode'],
    WanVideoVAELoader: ['vae_model', 'dtype'],
    CLIPVisionLoader: ['clip_name'],
    WanVideoLoraSelect: ['lora', 'strength_model', 'fuse_lora'],
    WanVideoBlockSwap: ['double_blocks_to_swap', 'single_blocks_to_swap'],
    WanVideoSampler: ['shift', 'steps', 'cfg', 'seed', 'sampler', 'teacache', 'context_windows', 'parallel_batch'],
    WanVideoImageToVideoMultiTalk: ['num_frames', 'frame_rate'],
    Wav2VecModelLoader: ['wav2vec_model'],
    DownloadAndLoadWav2VecModel: ['repo_id', 'subfolder'],
    MultiTalkModelLoader: ['multitalk_model'],
    WanVideoTextEncodeCached: ['t5_model', 't5_precision', 'prompt'],
    ImageResizeKJv2: ['width', 'height', 'interpolation', 'resize_method', 'border_color', 'crop_position', 'divisibility', 'device'],
    VHS_VideoCombine: ['frame_rate', 'loop_count', 'filename_prefix', 'format', 'pingpong', 'save_output'],
};

export function convertToAPIFormat(uiWorkflow: UIWorkflow): APIWorkflow {
    const apiWorkflow: APIWorkflow = {};

    // Build link map: link_id -> [source_node_id, source_output_idx]
    const linkMap = new Map<number, [string, number]>();
    for (const link of uiWorkflow.links || []) {
        linkMap.set(link[0], [String(link[1]), link[2]]);
    }

    // Convert each node
    for (const node of uiWorkflow.nodes || []) {
        const nodeId = String(node.id);
        const nodeType = node.type;

        // Skip certain node types
        if (['Reroute', 'Note', 'PrimitiveNode'].includes(nodeType)) {
            continue;
        }

        const inputs: Record<string, unknown> = {};

        // Process linked inputs
        for (const inp of node.inputs || []) {
            if (inp.link !== undefined && inp.link !== null && linkMap.has(inp.link)) {
                inputs[inp.name] = linkMap.get(inp.link);
            }
        }

        // Process widget values
        const widgetNames = WIDGET_MAPPINGS[nodeType] || [];
        const widgetValues = node.widgets_values || [];

        for (let i = 0; i < Math.min(widgetNames.length, widgetValues.length); i++) {
            if (widgetValues[i] !== null && widgetValues[i] !== undefined) {
                inputs[widgetNames[i]] = widgetValues[i];
            }
        }

        apiWorkflow[nodeId] = {
            class_type: nodeType,
            inputs,
        };
    }

    return apiWorkflow;
}

/**
 * Update specific input values in an API workflow
 */
export function updateWorkflowInputs(
    workflow: APIWorkflow,
    updates: Record<string, Record<string, unknown>>
): APIWorkflow {
    const updated = { ...workflow };

    for (const [nodeId, inputs] of Object.entries(updates)) {
        if (updated[nodeId]) {
            updated[nodeId] = {
                ...updated[nodeId],
                inputs: {
                    ...updated[nodeId].inputs,
                    ...inputs,
                },
            };
        }
    }

    return updated;
}
