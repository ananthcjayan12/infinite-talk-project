#!/usr/bin/env python3
"""
RunPod Wan 2.2 Template Orchestrator
====================================
1. Creates a RunPod template with a built-in model download startup script.
2. Deploys pods using that template for a "zero-touch" setup.
3. Executes inline commands on running pods via SSH.

Usage:
    export RUNPOD_API_KEY="your_api_key_here"
    python wan_orchestrator.py create-template
    python wan_orchestrator.py start
    python wan_orchestrator.py exec <pod_id> "<command>"
"""

import os
import sys
import json
import time
import requests
import paramiko

# ============================================
# CONFIGURATION
# ============================================
RUNPOD_API_KEY = os.environ.get("RUNPOD_API_KEY")
RUNPOD_API_URL = "https://api.runpod.io/graphql"

TEMPLATE_NAME = "Wan-2.2-Auto-Setup"
CONTAINER_IMAGE = "runpod/comfyui:latest"

# The startup script we will put in the template
STARTUP_SCRIPT = r"""#!/bin/bash
echo "--- Starting Wan 2.2 Auto-Setup ---"
apt-get update && apt-get install -y wget

python3 -c "
import os, subprocess
MODEL_DOWNLOADS = [
    {'url': 'https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors', 'dir': 'text_encoders', 'filename': 'umt5_xxl_fp8_e4m3fn_scaled.safetensors'},
    {'url': 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors', 'dir': 'vae', 'filename': 'wan_2.1_vae.safetensors'},
    {'url': 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors', 'dir': 'diffusion_models', 'filename': 'wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors'},
    {'url': 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors', 'dir': 'diffusion_models', 'filename': 'wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors'},
    {'url': 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors', 'dir': 'loras', 'filename': 'wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors'},
    {'url': 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors', 'dir': 'loras', 'filename': 'wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors'}
]
base_path = '/workspace/ComfyUI/models'
for item in MODEL_DOWNLOADS:
    target_dir = os.path.join(base_path, item['dir'])
    filepath = os.path.join(target_dir, item['filename'])
    os.makedirs(target_dir, exist_ok=True)
    if not os.path.exists(filepath):
        print(f'Downloading {item[\"filename\"]}...')
        subprocess.run(['wget', '-c', '-O', filepath, item['url']])
"

echo "--- Setup Complete. Starting ComfyUI ---"
/start.sh
"""

# ============================================
# API HELPERS
# ============================================

def graphql_request(query: str, variables: dict = None):
    if not RUNPOD_API_KEY:
        print("❌ Error: RUNPOD_API_KEY not set!")
        sys.exit(1)
    
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {RUNPOD_API_KEY}"}
    payload = {"query": query, "variables": variables}
    response = requests.post(RUNPOD_API_URL, json=payload, headers=headers)
    
    if response.status_code != 200:
        print(f"❌ API Error: {response.status_code}\n{response.text}")
        sys.exit(1)
    
    return response.json()["data"]

def get_pod_ssh_info(pod_id: str):
    """Get SSH IP and port for a running pod."""
    query = """
    query Pod($podId: String!) {
        pod(input: { podId: $podId }) {
            id
            desiredStatus
            runtime {
                ports {
                    ip
                    isIpPublic
                    privatePort
                    publicPort
                }
            }
        }
    }
    """
    data = graphql_request(query, {"podId": pod_id})
    pod = data.get("pod")
    if not pod or pod.get("desiredStatus") != "RUNNING":
        return None, None
    
    for port in (pod.get("runtime") or {}).get("ports") or []:
        if port["privatePort"] == 22 and port["isIpPublic"]:
            return port["ip"], int(port["publicPort"])
    return None, None

# ============================================
# EXEC COMMAND
# ============================================

def exec_command(pod_id: str, command: str):
    """Execute an inline command on a running pod via SSH."""
    print(f"📡 Fetching SSH info for pod {pod_id}...")
    ip, port = get_pod_ssh_info(pod_id)
    
    if not ip or not port:
        print("❌ Could not get SSH info. Is the pod running?")
        return
    
    print(f"🔗 Connecting to {ip}:{port}...")
    
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    
    try:
        client.connect(ip, port=port, username="root", timeout=10, look_for_keys=True, allow_agent=True)
        print(f"✅ Connected. Executing command...")
        
        stdin, stdout, stderr = client.exec_command(command)
        
        # Stream output
        for line in stdout:
            print(line.strip())
        for line in stderr:
            print(f"[stderr] {line.strip()}")
        
        exit_code = stdout.channel.recv_exit_status()
        print(f"\n✅ Command finished with exit code: {exit_code}")
        
    except paramiko.PasswordRequiredException:
        print("❌ SSH key is encrypted. Add it to ssh-agent or use an unencrypted key.")
    except Exception as e:
        print(f"❌ SSH Error: {e}")
    finally:
        client.close()

def setup_models(pod_id: str):
    """Download Wan 2.2 models to the pod."""
    print(f"📥 Setting up Wan 2.2 models on pod {pod_id}...")
    
    # First, create the script file on the pod
    create_script_cmd = '''cat > /tmp/download_models.py << 'EOF'
import os
import subprocess

# Model downloads with expected sizes in MB (from HuggingFace)
MODEL_DOWNLOADS = [
    {"url": "https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors", "dir": "text_encoders", "filename": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "expected_mb": 6300},
    {"url": "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors", "dir": "vae", "filename": "wan_2.1_vae.safetensors", "expected_mb": 242},
    {"url": "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", "dir": "diffusion_models", "filename": "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", "expected_mb": 13310},
    {"url": "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors", "dir": "diffusion_models", "filename": "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors", "expected_mb": 13310},
    {"url": "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors", "dir": "loras", "filename": "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors", "expected_mb": 1140},
    {"url": "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors", "dir": "loras", "filename": "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors", "expected_mb": 1140}
]

base_path = "/workspace/runpod-slim/ComfyUI/models"
print("Starting Wan 2.2 model downloads...")
print(f"Total models to check: {len(MODEL_DOWNLOADS)}")

for i, item in enumerate(MODEL_DOWNLOADS, 1):
    target_dir = os.path.join(base_path, item["dir"])
    filepath = os.path.join(target_dir, item["filename"])
    os.makedirs(target_dir, exist_ok=True)
    
    expected_bytes = item["expected_mb"] * 1024 * 1024
    min_size = expected_bytes * 0.9  # Allow 10% tolerance
    
    needs_download = False
    
    if os.path.exists(filepath):
        actual_size = os.path.getsize(filepath)
        actual_mb = actual_size / (1024*1024)
        
        if actual_size < min_size:
            print(f"[{i}/{len(MODEL_DOWNLOADS)}] {item['filename']} is incomplete ({actual_mb:.1f} MB < {item['expected_mb']} MB expected)")
            print(f"    Removing incomplete file and re-downloading...")
            os.remove(filepath)
            needs_download = True
        else:
            print(f"[{i}/{len(MODEL_DOWNLOADS)}] {item['filename']} OK ({actual_mb:.1f} MB)")
    else:
        needs_download = True
    
    if needs_download:
        print(f"[{i}/{len(MODEL_DOWNLOADS)}] Downloading {item['filename']} (~{item['expected_mb']} MB)...")
        result = subprocess.run(["wget", "--progress=dot:giga", "-c", "-O", filepath, item["url"]])
        if result.returncode == 0:
            size_mb = os.path.getsize(filepath) / (1024*1024)
            print(f"    Done! ({size_mb:.1f} MB)")
        else:
            print(f"    FAILED with code {result.returncode}")

print("--- All models ready! ---")
EOF
'''
    
    print("📝 Creating download script on pod...")
    exec_command(pod_id, create_script_cmd)
    
    print("🚀 Running download script...")
    exec_command(pod_id, "apt-get update -qq && apt-get install -y -qq wget && python3 /tmp/download_models.py")





# ============================================
# TEMPLATE & POD MANAGEMENT
# ============================================

def create_template():
    """Create the custom Wan template on RunPod."""
    print(f"🛠️ Creating RunPod template: {TEMPLATE_NAME}...")
    
    query = """
    mutation saveTemplate($input: SaveTemplateInput!) {
        saveTemplate(input: $input) {
            id
            name
        }
    }
    """
    
    variables = {
        "input": {
            "name": TEMPLATE_NAME,
            "imageName": CONTAINER_IMAGE,
            "dockerArgs": f"/bin/bash -c \"{STARTUP_SCRIPT.replace('"', '\\"')}\"",
            "containerDiskInGb": 100,
            "volumeInGb": 0,
            "ports": "8188/http,22/tcp",
            "isServerless": False,
            "startSsh": True
        }
    }
    
    data = graphql_request(query, variables)
    template_id = data["saveTemplate"]["id"]
    print(f"✅ Template created! ID: {template_id}")
    return template_id

def get_template_id():
    """Find the template ID by name."""
    query = "{ myself { templates { id name } } }"
    data = graphql_request(query)
    for t in data["myself"]["templates"]:
        if t["name"] == TEMPLATE_NAME:
            return t["id"]
    return None

def start_pod():
    """Deploy a pod using the Wan template."""
    template_id = "cw3nka7d08"
    if not template_id:
        print("❌ Template not found. Run 'python wan_orchestrator.py create-template' first.")
        return

    print(f"🚀 Launching Wan Pod using template {TEMPLATE_NAME}...")
    
    query = """
    mutation createPod($input: PodFindAndDeployOnDemandInput!) {
        podFindAndDeployOnDemand(input: $input) {
            id
            desiredStatus
        }
    }
    """
    
    pub_key = None
    if os.path.exists(os.path.expanduser("~/.ssh/id_rsa.pub")):
        with open(os.path.expanduser("~/.ssh/id_rsa.pub"), "r") as f:
            pub_key = f.read().strip()

    variables = {
        "input": {
            "name": "Wan-Video-Gen-Auto",
            "templateId": template_id,
            "gpuTypeId": "NVIDIA GeForce RTX 4090",
            "gpuCount": 1,
            "cloudType": "COMMUNITY",
            "env": [{"key": "PUBLIC_KEY", "value": pub_key}] if pub_key else []
        }
    }
    
    data = graphql_request(query, variables)
    pod_id = data["podFindAndDeployOnDemand"]["id"]
    print(f"✅ Pod {pod_id} requested. Link:")
    print(f"   https://{pod_id}-8188.proxy.runpod.net")

# ============================================
# VIDEO GENERATION API
# ============================================

def generate_video(pod_id: str, image_path: str, prompt: str):
    """Generate video using ComfyUI API on the pod."""
    import base64
    
    comfyui_url = f"https://{pod_id}-8188.proxy.runpod.net"
    
    print(f"🎬 Generating video on pod {pod_id}...")
    print(f"   Image: {image_path}")
    print(f"   Prompt: {prompt[:50]}...")
    
    # 1. Load the workflow template
    workflow_path = os.path.join(os.path.dirname(__file__), "API", "api_img_to_video.json")
    with open(workflow_path, "r") as f:
        workflow = json.load(f)
    
    # 2. Upload the image to ComfyUI
    image_filename = os.path.basename(image_path)
    print(f"📤 Uploading image to ComfyUI...")
    
    with open(image_path, "rb") as img_file:
        files = {"image": (image_filename, img_file, "image/png")}
        upload_resp = requests.post(f"{comfyui_url}/upload/image", files=files)
    
    if upload_resp.status_code != 200:
        print(f"❌ Image upload failed: {upload_resp.text}")
        return
    
    upload_data = upload_resp.json()
    uploaded_name = upload_data.get("name", image_filename)
    print(f"✅ Image uploaded as: {uploaded_name}")
    
    # 3. Update the workflow with user inputs
    # Node 97 = LoadImage (set the image filename)
    workflow["97"]["inputs"]["image"] = uploaded_name
    
    # Node 93 = Positive prompt
    workflow["93"]["inputs"]["text"] = prompt
    
    # 4. Queue the prompt
    print(f"📋 Queuing workflow...")
    queue_resp = requests.post(f"{comfyui_url}/prompt", json={"prompt": workflow})
    
    if queue_resp.status_code != 200:
        print(f"❌ Queue failed: {queue_resp.text}")
        return
    
    queue_data = queue_resp.json()
    prompt_id = queue_data.get("prompt_id")
    print(f"✅ Queued! Prompt ID: {prompt_id}")
    
    # 5. Poll for completion
    print(f"⏳ Waiting for generation (this may take several minutes)...")
    while True:
        history_resp = requests.get(f"{comfyui_url}/history/{prompt_id}")
        if history_resp.status_code == 200:
            history = history_resp.json()
            if prompt_id in history:
                outputs = history[prompt_id].get("outputs", {})
                if outputs:
                    print(f"✅ Generation complete!")
                    # Find the video output (node 108 = SaveVideo)
                    if "108" in outputs:
                        videos = outputs["108"].get("video", [])
                        for vid in videos:
                            filename = vid.get("filename", "output.mp4")
                            subfolder = vid.get("subfolder", "")
                            print(f"🎥 Video saved: {subfolder}/{filename}")
                            print(f"   Download: {comfyui_url}/view?filename={filename}&subfolder={subfolder}&type=output")
                    return
        time.sleep(5)

# ============================================
# CLI
# ============================================

def main():
    if len(sys.argv) < 2:
        print("Usage:")
        print("  python wan_orchestrator.py create-template")
        print("  python wan_orchestrator.py start")
        print("  python wan_orchestrator.py setup <pod_id>")
        print('  python wan_orchestrator.py exec <pod_id> "<cmd>"')
        print('  python wan_orchestrator.py generate <pod_id> <image_path> "<prompt>"')
        sys.exit(1)
    
    cmd = sys.argv[1].lower()
    
    if cmd == "create-template":
        create_template()
    elif cmd == "start":
        start_pod()
    elif cmd == "setup":
        if len(sys.argv) < 3:
            print("Usage: python wan_orchestrator.py setup <pod_id>")
            sys.exit(1)
        setup_models(sys.argv[2])
    elif cmd == "exec":
        if len(sys.argv) < 4:
            print('Usage: python wan_orchestrator.py exec <pod_id> "<command>"')
            sys.exit(1)
        exec_command(sys.argv[2], sys.argv[3])
    elif cmd == "generate":
        if len(sys.argv) < 5:
            print('Usage: python wan_orchestrator.py generate <pod_id> <image_path> "<prompt>"')
            sys.exit(1)
        generate_video(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(f"Unknown command: {cmd}")

if __name__ == "__main__":
    main()



