# ⚡ Stateless Serverless Video Pipeline (Cloudflare + RunPod)

## 🎯 Objective
A zero-fixed-cost, scalable video generation platform.
*   **No Persistent Storage:** Models download on-the-fly (Stateless).
*   **No VPS:** Logic runs on Cloudflare Workers.
*   **Web Interface:** React app on Cloudflare Pages.
*   **Batching:** Generating 3-5 videos per session efficiently.

## 🔄 Architecture Flowchart

```mermaid
flowchart TD
    User[User - React App]
    CFW[Cloudflare Worker]
    R2[Cloudflare R2 Bucket]
    RunPod[RunPod API]
    GPU[GPU Pod - RTX 4090]
    Results[Video Files]

    %% Flow
    User -- Uploads Image + 3 Audios --> CFW
    CFW -- Saves Assets --> R2
    CFW -- Checks Queue --> RunPod
    RunPod -- Spawns --> GPU
    
    subgraph GPU_Pod_Lifecycle [GPU Pod Lifecycle]
        Init[Boot & Download Models]
        Comfy[ComfyUI Server]
        Job1[Video 1]
        Job2[Video 2]
        Job3[Video 3]
        
        Init --> Comfy
        Comfy --> Job1
        Comfy --> Job2
        Comfy --> Job3
    end
    
    CFW -- Sends Batch JSON --> GPU
    Job1 -- Uploads --> R2
    Job2 -- Uploads --> R2
    Job3 -- Uploads --> R2
    
    R2 -- Updates Status --> CFW
    CFW -- Download Link --> User
    
    %% Termination
    CFW -- Idle for 5m? --> RunPod
    RunPod -- Terminate --> GPU
```

## 🏗️ Technical Stack

| Component         | Technology                  | Cost Strategy                         |
| :---------------- | :-------------------------- | :------------------------------------ |
| **Frontend**      | **React + Vite** (CF Pages) | Free Hosting                          |
| **Backend**       | **Cloudflare Workers** (TS) | Free / Cheap ($5/mo)                  |
| **Storage**       | **Cloudflare R2**           | Zero Egress Fees (Critical for video) |
| **Compute**       | **RunPod GPU (On-Demand)**  | Pay per second active ($0.44/hr)      |
| **Model Storage** | **None** (HuggingFace)      | Download only when Pod starts         |

---

## 📅 Implementation Plan

### Phase 1: The "Stateless" Boot Script (The 3-Minute Miracle)
We need a startup script that saturates the 10Gbps link to download 30GB of models rapidly.
*   **Tool:** `aria2` (Multi-connection downloader, faster than huggingface-cli).
*   **Strategy:** Parallel downloads of VAE, Checkpoints, and Text Encoders.
*   **Action:** Create a bash script `boot.sh` that installs torch, downloads models, and starts ComfyUI.

### Phase 2: Cloudflare Integration (The Backbone)
1.  **Setup R2 Bucket:** Create bucket `infinite-talk-assets`.
2.  **Worker Logic:**
    *   `POST /upload`: Secure pre-signed URL for frontend to upload files.
    *   `POST /generate`:
        *   Check for active Pod ID in **KV Store**.
        *   If none, call RunPod to deploy template.
        *   Wait for HTTP 200 OK from Pod.
    *   `POST /webhook`: Pod calls this when video is done.

### Phase 3: The ComfyUI "Listener"
We found that sending prompts via API is strictly necessary.
*   **Script:** Python script inside the Docker template that acts as a bridge.
    *   Polls the Queue.
    *   When finished, uploads `output.mp4` to R2 using S3 compatibility.

### Phase 4: Frontend (React)
1.  **Multi-Audio Uploader:** Drag & drop 1 image + N audio files.
2.  **Translation Hook:** (Optional) Before upload, send audio to OpenAI Whisper -> Translate -> TTS -> Upload new audio.
3.  **Status Dashboard:** Real-time progress monitoring.

## 💰 Revised Cost Analysis
*   **Storage (Models):** $0 (Downloaded ephemeral).
*   **Startup Cost:** ~3 mins per session ($0.02).
*   **Generation:** ~5 mins per video.
*   **Batch of 3 Videos:**
    *   Boot: 3 min
    *   Render: 15 min
    *   Total: 18 min = **$0.13** total cost.
*   **Hosting:** **Free** (Cloudflare Free Tier).

---

**Shall we start by creating the `boot.sh` script to verify we can really download everything in 3 minutes?**
