/**
 * API client for InfiniteTalk Cloudflare Worker
 */

// Default to local development, override in production
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8787';

export interface GenerateResponse {
    jobId: string;
    status: string;
}

export interface StatusResponse {
    jobId: string;
    status: 'pending' | 'starting_pod' | 'uploading' | 'generating' | 'complete' | 'error';
    error?: string;
}

export const api = {
    /**
     * Start a new video generation job
     */
    async generate(image: File, audio: File): Promise<GenerateResponse> {
        const formData = new FormData();
        formData.append('image', image);
        formData.append('audio', audio);

        const response = await fetch(`${API_BASE}/generate`, {
            method: 'POST',
            body: formData,
        });

        if (!response.ok) {
            const error = await response.json() as { error: string };
            throw new Error(error.error || 'Failed to start generation');
        }

        return response.json();
    },

    /**
     * Check job status
     */
    async getStatus(jobId: string): Promise<StatusResponse> {
        const response = await fetch(`${API_BASE}/status/${jobId}`);

        if (!response.ok) {
            const error = await response.json() as { error: string };
            throw new Error(error.error || 'Failed to get status');
        }

        return response.json();
    },

    /**
     * Get video result URL
     */
    getResultUrl(jobId: string): string {
        return `${API_BASE}/result/${jobId}`;
    },

    /**
     * Poll for completion
     */
    async waitForCompletion(
        jobId: string,
        onProgress?: (status: StatusResponse) => void,
        maxWaitMs = 900000 // 15 minutes
    ): Promise<string> {
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const status = await this.getStatus(jobId);

            if (onProgress) {
                onProgress(status);
            }

            if (status.status === 'complete') {
                return this.getResultUrl(jobId);
            }

            if (status.status === 'error') {
                throw new Error(status.error || 'Generation failed');
            }

            // Wait 3 seconds before polling again
            await new Promise(resolve => setTimeout(resolve, 3000));
        }

        throw new Error('Timeout waiting for video');
    },

    /**
     * Retry a failed job
     */
    async retry(jobId: string): Promise<StatusResponse> {
        const response = await fetch(`${API_BASE}/retry/${jobId}`);

        if (!response.ok) {
            const error = await response.json() as { error: string };
            throw new Error(error.error || 'Failed to retry');
        }

        return response.json();
    },
};
