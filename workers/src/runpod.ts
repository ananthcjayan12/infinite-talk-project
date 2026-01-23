/**
 * RunPod API Client for Cloudflare Workers
 */

import type { Env } from './index';

const RUNPOD_API_URL = 'https://api.runpod.io/graphql';

interface PodInfo {
    id: string;
    status: string;
    comfyuiUrl: string;
}

export const runpodApi = {
    /**
     * Start a new pod with the configured template
     */
    async startPod(env: Env): Promise<PodInfo> {
        const query = `
      mutation {
        podFindAndDeployOnDemand(
          input: {
            templateId: "${env.RUNPOD_TEMPLATE_ID}"
            networkVolumeId: "${env.RUNPOD_VOLUME_ID}"
            gpuTypeId: "${env.GPU_TYPE}"
            name: "InfiniteTalk-Worker"
            cloudType: SECURE
            volumeInGb: 0
            containerDiskInGb: 20
            minVcpuCount: 4
            minMemoryInGb: 16
            gpuCount: 1
            startSsh: true
          }
        ) {
          id
          desiredStatus
          runtime {
            ports {
              privatePort
              publicPort
            }
          }
        }
      }
    `;

        console.log('=== RUNPOD API REQUEST ===');
        console.log('URL:', RUNPOD_API_URL);
        console.log('Template ID:', env.RUNPOD_TEMPLATE_ID);
        console.log('Volume ID:', env.RUNPOD_VOLUME_ID);
        console.log('GPU Type:', env.GPU_TYPE);
        console.log('API Key present:', !!env.RUNPOD_API_KEY);

        const response = await fetch(RUNPOD_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${env.RUNPOD_API_KEY}`,
            },
            body: JSON.stringify({ query }),
        });

        const responseText = await response.text();
        console.log('=== RUNPOD API RESPONSE ===');
        console.log('Status:', response.status);
        console.log('Body:', responseText);

        let data;
        try {
            data = JSON.parse(responseText) as { data?: { podFindAndDeployOnDemand?: { id: string } }, errors?: { message: string }[] };
        } catch (e) {
            throw new Error(`Failed to parse RunPod response: ${responseText}`);
        }

        if (data.errors) {
            console.log('=== RUNPOD ERRORS ===');
            console.log(JSON.stringify(data.errors, null, 2));
            throw new Error(`RunPod error: ${data.errors[0]?.message || 'Unknown error'}`);
        }

        const pod = data.data?.podFindAndDeployOnDemand;
        if (!pod) {
            throw new Error(`Failed to create pod. Response: ${responseText}`);
        }

        console.log('=== POD CREATED ===');
        console.log('Pod ID:', pod.id);

        return {
            id: pod.id,
            status: 'STARTING',
            comfyuiUrl: `https://${pod.id}-8188.proxy.runpod.net`,
        };
    },

    /**
     * Wait for pod to be ready (ComfyUI responding)
     */
    async waitForPod(podId: string, env: Env, maxWaitMs = 300000): Promise<void> {
        const startTime = Date.now();
        const comfyuiUrl = `https://${podId}-8188.proxy.runpod.net`;

        while (Date.now() - startTime < maxWaitMs) {
            try {
                // Check if ComfyUI is responding
                const response = await fetch(`${comfyuiUrl}/system_stats`, {
                    method: 'GET',
                });

                if (response.ok) {
                    console.log('ComfyUI is ready');
                    return;
                }
            } catch (e) {
                // ComfyUI not ready yet
            }

            // Wait 5 seconds before retrying
            await new Promise(resolve => setTimeout(resolve, 5000));
        }

        throw new Error('Timeout waiting for pod to be ready');
    },

    /**
     * Quick check if pod is ready (non-blocking)
     */
    async isPodReady(comfyuiUrl: string): Promise<boolean> {
        try {
            const response = await fetch(`${comfyuiUrl}/system_stats`, {
                method: 'GET',
                signal: AbortSignal.timeout(5000),
            });
            return response.ok;
        } catch (e) {
            return false;
        }
    },

    /**
     * Stop a pod
     */
    async stopPod(podId: string, env: Env): Promise<void> {
        const query = `
      mutation {
        podStop(input: { podId: "${podId}" }) {
          id
          desiredStatus
        }
      }
    `;

        await fetch(RUNPOD_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${env.RUNPOD_API_KEY}`,
            },
            body: JSON.stringify({ query }),
        });
    },

    /**
     * Get pod status
     */
    async getPodStatus(podId: string, env: Env): Promise<string> {
        const query = `
      query {
        pod(input: { podId: "${podId}" }) {
          id
          desiredStatus
          runtime {
            uptimeInSeconds
          }
        }
      }
    `;

        const response = await fetch(RUNPOD_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${env.RUNPOD_API_KEY}`,
            },
            body: JSON.stringify({ query }),
        });

        const data = await response.json() as { data?: { pod?: { desiredStatus: string } } };
        return data.data?.pod?.desiredStatus || 'UNKNOWN';
    },
};
