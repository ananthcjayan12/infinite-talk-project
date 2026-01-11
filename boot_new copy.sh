echo "⏱️  [$(date)] Starting Boot Sequence (Persistent Mode)..."
START_TIME=$(date +%s)

echo "📦 Installing System Dependencies..."
(
    apt-get update -qq && \
    apt-get install -y -qq ffmpeg libgl1 libsndfile1 > /dev/null 2>&1
    echo "✅ System Deps Installed"
) &
PID_SYS=$!

# ----------------------------------------------------------------
# 4. FRESH INSTALL (Only runs if venv doesn't exist)
# ----------------------------------------------------------------
echo "⚙️  Installing ComfyUI & Node Requirements..."
cd /workspace/ComfyUI

# ComfyUI core requirements (PyTorch already in base image)
pip install --no-cache-dir -r requirements.txt > /dev/null 2>&1

# Custom node requirements (all nodes)
pip install --no-cache-dir -r custom_nodes/ComfyUI-WanVideoWrapper/requirements.txt > /dev/null 2>&1
pip install --no-cache-dir -r custom_nodes/ComfyUI-KJNodes/requirements.txt > /dev/null 2>&1
pip install --no-cache-dir -r custom_nodes/ComfyUI-VideoHelperSuite/requirements.txt > /dev/null 2>&1
pip install --no-cache-dir -r custom_nodes/ComfyUI-MelBandRoFormer/requirements.txt > /dev/null 2>&1

# Additional dependencies (missing from requirements.txt files)
pip install --no-cache-dir \
    librosa \
    rotary-embedding-torch \
    einops \
    beartype \
    soundfile \
    audioread \
    > /dev/null 2>&1

# Optional: Performance optimizations (uncomment if needed)
# pip install --no-cache-dir sageattention onnx onnxruntime-gpu > /dev/null 2>&1

echo "✅ Node Requirements Installed"

# ----------------------------------------------------------------
# 5. WAIT FOR PARALLEL JOBS
# ----------------------------------------------------------------
wait $PID_SYS

# ----------------------------------------------------------------
# 6. BOOT COMPLETE
# ----------------------------------------------------------------
END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
echo "✅ BOOT COMPLETE in ${DURATION} seconds!"

# ----------------------------------------------------------------
# 7. LAUNCH COMFYUI
# ----------------------------------------------------------------
echo "🎬 Starting ComfyUI..."
cd /workspace/ComfyUI
export COMFY_TRUST_WHEELS_TO_LOAD_ANYTHING=true
python main.py --listen --port 8188
