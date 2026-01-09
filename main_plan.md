This guide is specifically optimized for a **Backend Engineer** workflow. It bypasses the "standard" slow setup and focuses on the high-efficiency pipeline we discussed to get your render times down from **15 minutes** to approximately **5 minutes** per reel.

Save the following content as `runpod_infinitetalk_guide.md`.

---

# 🚀 Professional Guide: Infinite Talk on RunPod (High-Efficiency)

## 1. Account Setup & Provisioning

1. **Create Account:** Sign up at [RunPod.io](https://www.runpod.io/).
2. **Add Credits:** Go to **Billing**. For this model, I recommend starting with **$10**.
   * *Note:* At $0.44/hr, $10 will give you ~22 hours of GPU time, enough for over 200 reels.

3. **Create a Network Volume (Crucial):**
   * Go to **Storage** -> **Network Volumes** -> **Create**.
   * Name: `ai-models-storage` | Size: `40GB` | Data Center: `US-East-1` (or your preferred).
   * **Cost:** ~$2.80/month (40GB × $0.07/GB)
   * **Why?** This prevents you from having to re-download ~20GB of weights every time you start a new pod.

## 2. Configure SSH Access (One-Time Setup)

Before deploying, set up SSH for easier file transfers:

1. **Check if you have an SSH key** (run in your Mac Terminal):
   ```bash
   cat ~/.ssh/id_rsa.pub || cat ~/.ssh/id_ed25519.pub
   ```
   
2. **If no key exists**, generate one:
   ```bash
   ssh-keygen -t rsa -b 4096 -C "your_email@example.com"
   # Press Enter for default location, optionally set a passphrase
   ```

3. **Copy your public key:**
   ```bash
   cat ~/.ssh/id_rsa.pub | pbcopy
   # Key is now in your clipboard!
   ```

4. **Add to RunPod:**
   * Go to **Settings** (left sidebar) → **SSH Public Keys** → **Add Key**
   * Paste your key → **Save**
   * This key will be available for all future pods.

## 3. Launching the GPU Pod

1. **Select GPU:** In the left sidebar, click **Pods** (under "Manage") → Click **+ Deploy** → Choose **Secure Cloud** → Find an **RTX 4090** ($0.50/hr).
   * *Note:* Community Cloud is cheaper but may not have your Network Volume region available.
   
2. **Select Template:** Choose **RunPod PyTorch 2.4.0** (or latest).

3. **Attach Network Volume:**
   * In the "Network Volume" dropdown, select `ai-models-storage`.
   * This ensures your data persists between sessions.

4. **Configure Options:**
   * ✅ **Start Jupyter notebook** - Keep checked (provides web terminal)
   * ✅ **SSH terminal access** - Check this (enables SSH file transfers)
   * **Expose HTTP Ports:** Change `8888` to `8888,8188` (add ComfyUI port)

5. **Deploy:** Click **Deploy On-Demand**.
   * *Billing starts immediately at ~$0.50/hr for RTX 4090*

## 4. Environment Setup (Run Every Session)

Since system packages reset when you terminate a pod, run this **every time you start a new pod**:

```bash
# 1. Update system dependencies
apt-get update && apt-get install -y ffmpeg libgl1

# 2. Upgrade PyTorch to 2.6 (Required for WanVideo)
pip install torch==2.6.0 torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124

# 3. Clone ComfyUI (Only needs to be done ONCE, assuming it's on the Network Volume)
if [ ! -d "/workspace/ComfyUI" ]; then
    cd /workspace
    git clone https://github.com/comfyanonymous/ComfyUI.git
    cd ComfyUI
    
    # Custom Nodes
    cd custom_nodes
    git clone https://github.com/Kijai/ComfyUI-WanVideoWrapper.git
    git clone https://github.com/Kijai/ComfyUI-KJNodes.git
    git clone https://github.com/Lt.Dr.Data/ComfyUI-VideoHelperSuite.git
    git clone https://github.com/Kijai/ComfyUI-MelBandRoFormer.git
    
    # Requirements
    cd /workspace/ComfyUI
    pip install -r requirements.txt
    find custom_nodes -name "requirements.txt" -exec pip install -r {} \;
    pip install flash-attn --no-build-isolation
fi
```

## 5. Model Weights (Verified Paths)

We have verified these exact paths and filenames. Ensure your `/workspace/ComfyUI/models` folder matches this:

| Component    | Path (inside `models/`)                   | Filename                                                         |
| ------------ | ----------------------------------------- | ---------------------------------------------------------------- |
| **VAE**      | `vae/wanvideo/`                           | `Wan2_1_VAE_bf16.safetensors`                                    |
| **Text Enc** | `text_encoders/`                          | `umt5-xxl-enc-bf16.safetensors`                                  |
| **Clip Vis** | `clip_vision/`                            | `clip_vision_h.safetensors`                                      |
| **LoRA**     | `loras/WanVideo/Lightx2v/`                | `lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors` |
| **Main**     | `diffusion_models/WanVideo/`              | `wan2.1_i2v_480p_14B_fp8_scaled.safetensors`                     |
| **Infinite** | `diffusion_models/WanVideo/InfiniteTalk/` | `Wan2_1-InfiniteTalk-Multi_fp8_e4m3fn_scaled_KJ.safetensors`     |
| **Audio**    | `diffusion_models/MelBandRoformer/`       | `MelBandRoformer_fp16.safetensors`                               |

## 6. Workflows (Horizontal & Vertical)

We have created two optimized workflows. **Always reload these from your local machine** to avoid path issues.

1.  **Horizontal Video (16:9)** - For YouTube/Web
    *   **File:** `wanvideo_I2V_InfiniteTalk_MDMZ.json`
    *   **Resolution:** 832x480

2.  **Vertical Video (9:16)** - For Reels/TikTok/Shorts
    *   **File:** `For_reels.json`
    *   **Resolution:** 480x832
    *   **Note:** We adjusted the global resolution constants to force vertical encoding.

*Note:* Ensure the `WanVideoModelLoader` node is set to `fp16` (not `fp16_fast`) and TeaCache nodes are removed for compatibility.

## 7. Running the Generator

1.  **Launch Server:**
    ```bash
    cd /workspace/ComfyUI
    python main.py --listen --port 8188
    ```
2.  **Connect:** In RunPod Dashboard, click **Connect** -> **Connect to HTTP Service [Port 8188]**.
3.  **Generate:**
    *   Drag and drop `For_reels.json` (for vertical).
    *   Upload your **Input Image** (Headshot) and **Input Audio**.
    *   Click **Queue Prompt**.

## 8. Safe Shutdown & Cost Management

You have a **Network Volume** (`models` and `ComfyUI`), so your data IS SAFE to disconnect.

**To Eliminate Costs:**
1.  Go to **RunPod Dashboard** -> **Pods**.
2.  Click **Terminate** (Trash Icon) on your GPU Pod.
3.  **Confirm Termination.**

**Persistence Summary:**
*   ✅ **Storage Persists:** Your 40GB volume (`ai-models-storage`) stays active ($2.80/month).
*   ❌ **Compute Deleted:** The pod/GPU is deleted (stops the $0.44/hr charge).

**To Resume Work:**
1.  Deploy a new pod (same Template + **Attach Network Volume**).
2.  Run the **Environment Setup** (Step 4) to reinstall system packages.
3.  Run `python main.py --listen --port 8188`!