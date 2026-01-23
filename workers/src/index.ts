/**
 * InfiniteTalk API - Cloudflare Worker (Fixed)
 * 
 * Uses a stateless, poll-based approach that works within Worker limits.
 * Frontend polls /status to check progress.
 * 
 * Endpoints:
 * - POST /generate - Upload files, return job ID
 * - GET /status/:jobId - Check job status and trigger next step
 * - GET /result/:jobId - Get generated video
 */

import { runpodApi } from './runpod';
import { comfyuiApi } from './comfyui';

export interface Env {
    BUCKET: R2Bucket;
    RUNPOD_API_KEY: string;
    RUNPOD_VOLUME_ID: string;
    RUNPOD_TEMPLATE_ID: string;
    GPU_TYPE: string;
}

interface JobState {
    status: 'pending' | 'starting_pod' | 'waiting_pod' | 'uploading' | 'generating' | 'complete' | 'error';
    podId?: string;
    comfyuiUrl?: string;
    promptId?: string;
    error?: string;
    createdAt: number;
    lastUpdated: number;
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const path = url.pathname;

        // CORS headers
        const corsHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
        };

        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders });
        }

        try {
            // POST /generate - Start a new job
            if (path === '/generate' && request.method === 'POST') {
                const formData = await request.formData();
                const image = formData.get('image') as File | null;
                const audio = formData.get('audio') as File | null;

                if (!image || !audio) {
                    return jsonResponse({ error: 'Image and audio files required' }, 400, corsHeaders);
                }

                // Create job ID
                const jobId = crypto.randomUUID();

                // Store files in R2
                await env.BUCKET.put(`jobs/${jobId}/image.png`, await image.arrayBuffer(), {
                    httpMetadata: { contentType: image.type },
                });
                await env.BUCKET.put(`jobs/${jobId}/audio.wav`, await audio.arrayBuffer(), {
                    httpMetadata: { contentType: audio.type },
                });

                // Store initial job state
                const state: JobState = {
                    status: 'pending',
                    createdAt: Date.now(),
                    lastUpdated: Date.now(),
                };
                await env.BUCKET.put(`jobs/${jobId}/state.json`, JSON.stringify(state), {
                    httpMetadata: { contentType: 'application/json' },
                });

                return jsonResponse({ jobId, status: 'pending' }, 200, corsHeaders);
            }

            // GET /status/:jobId - Get status and trigger next step
            if (path.startsWith('/status/') && request.method === 'GET') {
                const jobId = path.split('/status/')[1];

                // Get current state
                const stateObj = await env.BUCKET.get(`jobs/${jobId}/state.json`);
                if (!stateObj) {
                    return jsonResponse({ error: 'Job not found' }, 404, corsHeaders);
                }

                const state: JobState = await stateObj.json();

                // Process next step based on current status
                const updatedState = await processNextStep(jobId, state, env);

                // Save updated state
                await env.BUCKET.put(`jobs/${jobId}/state.json`, JSON.stringify(updatedState), {
                    httpMetadata: { contentType: 'application/json' },
                });

                return jsonResponse({
                    jobId,
                    status: updatedState.status,
                    error: updatedState.error,
                    podId: updatedState.podId,
                }, 200, corsHeaders);
            }

            // GET /result/:jobId - Get video
            if (path.startsWith('/result/') && request.method === 'GET') {
                const jobId = path.split('/result/')[1];

                const video = await env.BUCKET.get(`jobs/${jobId}/output.mp4`);
                if (!video) {
                    return jsonResponse({ error: 'Video not found' }, 404, corsHeaders);
                }

                return new Response(video.body, {
                    headers: {
                        ...corsHeaders,
                        'Content-Type': 'video/mp4',
                    },
                });
            }

            // GET /stop/:jobId - Stop a job and its pod
            if (path.startsWith('/stop/') && request.method === 'GET') {
                const jobId = path.split('/stop/')[1];

                const stateObj = await env.BUCKET.get(`jobs/${jobId}/state.json`);
                if (stateObj) {
                    const state: JobState = await stateObj.json();
                    if (state.podId) {
                        try {
                            await runpodApi.stopPod(state.podId, env);
                        } catch (e) {
                            // Ignore stop errors
                        }
                    }
                    state.status = 'error';
                    state.error = 'Stopped by user';
                    await env.BUCKET.put(`jobs/${jobId}/state.json`, JSON.stringify(state));
                }

                return jsonResponse({ status: 'stopped' }, 200, corsHeaders);
            }

            // GET /debug - Show recent jobs
            if (path === '/debug' && request.method === 'GET') {
                const list = await env.BUCKET.list({ prefix: 'jobs/', delimiter: '/' });
                const jobs = list.delimitedPrefixes.slice(0, 10);
                return jsonResponse({ jobs }, 200, corsHeaders);
            }

            // GET /retry/:jobId - Reset job to pending for retry
            if (path.startsWith('/retry/') && request.method === 'GET') {
                const jobId = path.split('/retry/')[1];

                const stateObj = await env.BUCKET.get(`jobs/${jobId}/state.json`);
                if (!stateObj) {
                    return jsonResponse({ error: 'Job not found' }, 404, corsHeaders);
                }

                const state: JobState = await stateObj.json();

                // Reset to pending so it will try again
                state.status = 'pending';
                state.error = undefined;
                state.podId = undefined;
                state.comfyuiUrl = undefined;
                state.promptId = undefined;
                state.lastUpdated = Date.now();

                await env.BUCKET.put(`jobs/${jobId}/state.json`, JSON.stringify(state), {
                    httpMetadata: { contentType: 'application/json' },
                });

                return jsonResponse({ jobId, status: 'pending', message: 'Job reset for retry' }, 200, corsHeaders);
            }

            return jsonResponse({ error: 'Not found', path }, 404, corsHeaders);

        } catch (error) {
            console.error('Error:', error);
            return jsonResponse({
                error: error instanceof Error ? error.message : 'Internal error'
            }, 500, corsHeaders);
        }
    },
};

async function processNextStep(jobId: string, state: JobState, env: Env): Promise<JobState> {
    const updated = { ...state, lastUpdated: Date.now() };

    try {
        switch (state.status) {
            case 'pending':
                // Start pod
                console.log(`[${jobId}] Starting pod...`);
                const podInfo = await runpodApi.startPod(env);
                updated.status = 'waiting_pod';
                updated.podId = podInfo.id;
                updated.comfyuiUrl = podInfo.comfyuiUrl;
                console.log(`[${jobId}] Pod created: ${podInfo.id}`);
                break;

            case 'waiting_pod':
                // Check if pod is ready
                console.log(`[${jobId}] Checking pod ${state.podId}...`);
                const isReady = await runpodApi.isPodReady(state.comfyuiUrl!);
                if (isReady) {
                    updated.status = 'uploading';
                    console.log(`[${jobId}] Pod is ready!`);
                }
                break;

            case 'uploading':
                // Upload files to ComfyUI
                console.log(`[${jobId}] Uploading files...`);
                const imageData = await env.BUCKET.get(`jobs/${jobId}/image.png`);
                const audioData = await env.BUCKET.get(`jobs/${jobId}/audio.wav`);

                if (!imageData || !audioData) {
                    throw new Error('Files not found');
                }

                const imageName = await comfyuiApi.uploadFile(
                    state.comfyuiUrl!,
                    await imageData.arrayBuffer(),
                    'image.png',
                    'image/png'
                );
                const audioName = await comfyuiApi.uploadFile(
                    state.comfyuiUrl!,
                    await audioData.arrayBuffer(),
                    'audio.wav',
                    'audio/wav'
                );

                // Queue generation
                console.log(`[${jobId}] Queueing generation...`);
                const promptId = await comfyuiApi.queueGeneration(
                    state.comfyuiUrl!,
                    imageName,
                    audioName
                );
                updated.promptId = promptId;
                updated.status = 'generating';
                console.log(`[${jobId}] Generation queued: ${promptId}`);
                break;

            case 'generating':
                // Check if generation is complete
                console.log(`[${jobId}] Checking generation ${state.promptId}...`);
                const videoData = await comfyuiApi.checkForVideo(state.comfyuiUrl!, state.promptId!);
                if (videoData) {
                    await env.BUCKET.put(`jobs/${jobId}/output.mp4`, videoData);
                    updated.status = 'complete';
                    console.log(`[${jobId}] Generation complete!`);

                    // Stop pod to save costs
                    if (state.podId) {
                        await runpodApi.stopPod(state.podId, env);
                    }
                }
                break;

            case 'complete':
            case 'error':
                // No action needed
                break;
        }
    } catch (error) {
        console.error(`[${jobId}] Error:`, error);
        updated.status = 'error';
        updated.error = error instanceof Error ? error.message : 'Unknown error';

        // Try to stop pod on error
        if (state.podId) {
            try {
                await runpodApi.stopPod(state.podId, env);
            } catch (e) {
                // Ignore
            }
        }
    }

    return updated;
}

function jsonResponse(data: object, status: number, headers: Record<string, string>): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...headers, 'Content-Type': 'application/json' },
    });
}
