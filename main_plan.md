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

## 4. Environment Setup (Terminal)

Once the Pod is "Running," click **Connect** -> **Connect to Web Terminal**. Run these commands as a block:

```bash
# 1. Update and install dependencies
apt-get update && apt-get install -y ffmpeg libgl1
cd /workspace

# 2. Setup ComfyUI in your persistent storage
cd /workspace/storage
git clone https://github.com/comfyanonymous/ComfyUI.git
cd ComfyUI

# 3. Install required Custom Nodes for your JSON
cd custom_nodes
git clone https://github.com/Kijai/ComfyUI-WanVideoWrapper.git
git clone https://github.com/Kijai/ComfyUI-KJNodes.git
git clone https://github.com/Lt.Dr.Data/ComfyUI-VideoHelperSuite.git
git clone https://github.com/Kijai/ComfyUI-MelBandRoFormer.git
git clone https://github.com/Kijai/ComfyUI-TeaCache.git # THE SPEED FIX

# 4. Install all Python requirements
cd /workspace/storage/ComfyUI
pip install -r requirements.txt
find custom_nodes -name "requirements.txt" -exec pip install -r {} \;
pip install flash-attn --no-build-isolation

```

## 5. Downloading Model Weights

You must place the files in these exact paths within `/workspace/storage/ComfyUI/models/`:

| Model Type           | Destination Folder                        | Source Hint                                  |
| -------------------- | ----------------------------------------- | -------------------------------------------- |
| **Main Model (FP8)** | `diffusion_models/WanVideo/`              | `wan2.1_i2v_480p_14B_fp8_e4m3fn.safetensors` |
| **VAE**              | `vae/WanVideo/`                           | `Wan2_1_VAE_bf16.safetensors`                |
| **LoRA**             | `loras/WanVideo/`                         | `lightx2v_I2V_14B_480p_cfg_step_distill...`  |
| **InfiniteTalk**     | `diffusion_models/WanVideo/InfiniteTalk/` | `Wan2_1-InfiniteTalk-Multi_fp8...`           |
| **Wav2Vec**          | `wav2vec2/`                               | `wav2vec2-chinese-base_fp16.safetensors`     |

*Tip: Use `wget` or `huggingface-cli` to download these directly into the folders via terminal.*

## 6. Applying the "15min to 5min" Fix

To fix the slow rendering you experienced, modify your workflow in the ComfyUI interface:

1. **Add TeaCache Node:** Search for `WanVideoTeaCache`. Connect it between the `ModelLoader` and the `Sampler`. Set `rel_l1_thresh` to **0.15**.
2. **Change Sampler Settings:**
* **Sampler:** Change from `dpm++_sde` to **`dpmpp_2m`**.
* **Scheduler:** Use **`karras`**.


3. **Ensure Flash Attention:** In the `ModelLoader` node, set `attention_mode` to **`flash_attn`**.

## 7. Running the Workflow

1. **Launch ComfyUI:**
```bash
python main.py --listen --port 8188

```


2. **Access UI:** In RunPod, click **Connect** -> **HTTP Procedure (Port 8188)**.
3. **Upload JSON:** Drag and drop your `wanvideo_I2V_InfiniteTalk_MDMZ.json`.
4. **Upload Assets:** Upload your face photo to the `Load Image` node and your audio to `Load Audio`.
5. **Queue Prompt:** Hit **Queue Prompt**.

## 8. Shutdown (Cost Saving)

* **Don't just Stop:** "Stopping" a pod still charges you for the GPU reservation in some tiers.
* **Terminate:** Since your models and ComfyUI are on the **Network Volume**, you can **Terminate** the pod. Next time you start a new GPU, just mount the same volume, and all your files/nodes will be exactly where you left them.

---

**Would you like me to create a Python script that you can run on your local machine to automatically upload audio files to the RunPod and start the render?**