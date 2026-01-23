#!/bin/bash
set -e
echo "⏱️  [$(date)] Fast Boot..."
START_TIME=$(date +%s)
# Use temp for pip cache (prevent volume overflow)
export PIP_CACHE_DIR=/tmp/pip-cache
mkdir -p $PIP_CACHE_DIR
# System deps (background, fast)
apt-get update -qq && apt-get install -y -qq ffmpeg libgl1 libsndfile1 > /dev/null 2>&1 &
PID_SYS=$!
cd /workspace/ComfyUI
# Check if already installed (skip on subsequent runs)
if ! python -c "import librosa, einops" 2>/dev/null; then
    echo "⚙️  Installing dependencies (first boot only)..."
    
    # Upgrade PyTorch to 2.6 (required for CVE-2025-32434)
    # pip install --no-cache-dir torch==2.6.0 torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124 > /dev/null 2>&1
    
    # Parallel pip installs
    pip install --no-cache-dir -r requirements.txt > /dev/null 2>&1 &
    PID1=$!
    
    pip install --no-cache-dir \
        -r custom_nodes/ComfyUI-WanVideoWrapper/requirements.txt \
        -r custom_nodes/ComfyUI-KJNodes/requirements.txt \
        > /dev/null 2>&1 &
    PID2=$!
    
    pip install --no-cache-dir \
        -r custom_nodes/ComfyUI-VideoHelperSuite/requirements.txt \
        -r custom_nodes/ComfyUI-MelBandRoFormer/requirements.txt \
        librosa rotary-embedding-torch einops beartype soundfile audioread \
        > /dev/null 2>&1 &
    PID3=$!
    
    wait $PID1 $PID2 $PID3
    
    # Fix numpy version AFTER all other installs (numba requires numpy<2.4)
    pip install --no-cache-dir 'numpy<2.4' > /dev/null 2>&1
    
    echo "✅ Dependencies installed"
else
    echo "✅ Dependencies already installed (skipping)"
fi
wait $PID_SYS
END_TIME=$(date +%s)
echo "✅ BOOT COMPLETE in $((END_TIME - START_TIME)) seconds!"
echo "🎬 Starting ComfyUI..."
export COMFY_TRUST_WHEELS_TO_LOAD_ANYTHING=true
python main.py --listen --port 8188