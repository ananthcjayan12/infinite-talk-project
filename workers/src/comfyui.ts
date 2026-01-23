/**
 * ComfyUI API Client for Cloudflare Workers
 */

// InfiniteTalk workflow in API format
const WORKFLOW_TEMPLATE = {
    "313": { class_type: "LoadImage", inputs: { image: "" } },
    "125": { class_type: "LoadAudio", inputs: { audio: "" } },
    // ... other nodes will be loaded dynamically
};

export const comfyuiApi = {
    /**
     * Upload a file to ComfyUI
     */
    async uploadFile(
        baseUrl: string,
        data: ArrayBuffer,
        filename: string,
        contentType: string
    ): Promise<string> {
        const formData = new FormData();
        formData.append('image', new Blob([data], { type: contentType }), filename);
        formData.append('subfolder', '');
        formData.append('type', 'input');

        const response = await fetch(`${baseUrl}/upload/image`, {
            method: 'POST',
            body: formData,
        });

        if (!response.ok) {
            throw new Error(`Failed to upload ${filename}: ${response.statusText}`);
        }

        const result = await response.json() as { name: string };
        return result.name;
    },

    /**
     * Queue a generation with the InfiniteTalk workflow
     */
    async queueGeneration(
        baseUrl: string,
        imageName: string,
        audioName: string
    ): Promise<string> {
        // Fetch the workflow from ComfyUI (should be pre-loaded)
        // For now, we'll use a minimal workflow that just specifies the inputs

        // First, get object info to understand available nodes
        const objectInfoResponse = await fetch(`${baseUrl}/object_info`);
        if (!objectInfoResponse.ok) {
            throw new Error('Failed to get ComfyUI object info');
        }

        // Build the workflow with updated inputs
        const workflow = await this.buildWorkflow(baseUrl, imageName, audioName);

        const response = await fetch(`${baseUrl}/prompt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt: workflow,
                client_id: 'infinitetalk-worker',
            }),
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Failed to queue prompt: ${error}`);
        }

        const result = await response.json() as { prompt_id: string };
        return result.prompt_id;
    },

    /**
     * Build the workflow with updated image and audio inputs
     */
    async buildWorkflow(
        baseUrl: string,
        imageName: string,
        audioName: string
    ): Promise<Record<string, unknown>> {
        // Fetch the pre-saved workflow from ComfyUI
        // This assumes the workflow.json is available at a known endpoint
        // In practice, you might embed the workflow or store it in R2

        // For now, we'll construct a minimal workflow
        // The full workflow would be stored and retrieved from a known location

        // This is a simplified version - the full workflow should be loaded from storage
        const workflow: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {};

        // Load the base workflow
        // In production, this would be fetched from R2 or embedded
        const baseWorkflow = await this.getBaseWorkflow(baseUrl);

        // Update input nodes
        for (const [nodeId, node] of Object.entries(baseWorkflow)) {
            workflow[nodeId] = node as { class_type: string; inputs: Record<string, unknown> };

            if (node.class_type === 'LoadImage') {
                workflow[nodeId].inputs.image = imageName;
            } else if (node.class_type === 'LoadAudio') {
                workflow[nodeId].inputs.audio = audioName;
            }
        }

        return workflow;
    },

    /**
     * Get the base workflow (would be stored in R2 in production)
     */
    async getBaseWorkflow(baseUrl: string): Promise<Record<string, { class_type: string; inputs: Record<string, unknown> }>> {
        // Try to fetch from the workflows endpoint
        try {
            const response = await fetch(`${baseUrl}/api/workflows/infinitetalk`);
            if (response.ok) {
                return await response.json() as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
            }
        } catch (e) {
            // Workflow not found, use embedded version
        }

        // Return a minimal workflow that needs to be expanded
        // In production, store the full workflow in R2
        throw new Error('Workflow not found. Please ensure the InfiniteTalk workflow is saved on the ComfyUI instance.');
    },

    /**
     * Wait for generation to complete and return video data
     */
    async waitForVideo(
        baseUrl: string,
        promptId: string,
        maxWaitMs = 600000 // 10 minutes max
    ): Promise<ArrayBuffer> {
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const response = await fetch(`${baseUrl}/history/${promptId}`);

            if (!response.ok) {
                await new Promise(resolve => setTimeout(resolve, 3000));
                continue;
            }

            const history = await response.json() as Record<string, {
                outputs: Record<string, { gifs?: { filename: string; subfolder?: string }[] }>
            }>;

            const promptHistory = history[promptId];

            if (promptHistory) {
                // Look for video output
                for (const nodeId in promptHistory.outputs) {
                    const output = promptHistory.outputs[nodeId];
                    if (output.gifs && output.gifs.length > 0) {
                        const video = output.gifs[0];
                        const subfolder = video.subfolder || '';

                        // Download the video
                        const videoResponse = await fetch(
                            `${baseUrl}/view?filename=${encodeURIComponent(video.filename)}&type=output&subfolder=${encodeURIComponent(subfolder)}`
                        );

                        if (videoResponse.ok) {
                            return await videoResponse.arrayBuffer();
                        }
                    }
                }
            }

            // Wait 3 seconds before polling again
            await new Promise(resolve => setTimeout(resolve, 3000));
        }

        throw new Error('Timeout waiting for video generation');
    },

    /**
     * Check if video is ready (non-blocking)
     * Returns video data if ready, null otherwise
     */
    async checkForVideo(
        baseUrl: string,
        promptId: string
    ): Promise<ArrayBuffer | null> {
        try {
            const response = await fetch(`${baseUrl}/history/${promptId}`, {
                signal: AbortSignal.timeout(10000),
            });

            if (!response.ok) {
                return null;
            }

            const history = await response.json() as Record<string, {
                outputs: Record<string, { gifs?: { filename: string; subfolder?: string }[] }>
            }>;

            const promptHistory = history[promptId];

            if (promptHistory) {
                for (const nodeId in promptHistory.outputs) {
                    const output = promptHistory.outputs[nodeId];
                    if (output.gifs && output.gifs.length > 0) {
                        const video = output.gifs[0];
                        const subfolder = video.subfolder || '';

                        const videoResponse = await fetch(
                            `${baseUrl}/view?filename=${encodeURIComponent(video.filename)}&type=output&subfolder=${encodeURIComponent(subfolder)}`,
                            { signal: AbortSignal.timeout(30000) }
                        );

                        if (videoResponse.ok) {
                            return await videoResponse.arrayBuffer();
                        }
                    }
                }
            }

            return null;
        } catch (e) {
            return null;
        }
    },
};
