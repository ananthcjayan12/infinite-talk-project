#!/usr/bin/env python3
"""Test creating pod with ComfyUI template"""
import requests
import json
import os

API_KEY = os.environ.get("RUNPOD_API_KEY")

# Use RunPod's ComfyUI template
query = """
mutation createPod($input: PodFindAndDeployOnDemandInput!) {
    podFindAndDeployOnDemand(input: $input) {
        id
        name
        desiredStatus
        machine {
            podHostId
        }
    }
}
"""

variables = {
    "input": {
        "name": "InfiniteTalk-ComfyUI",
        "templateId": "cw3nka7d08",  # RunPod's ComfyUI template
        "gpuTypeId": "NVIDIA GeForce RTX 4090",
        "gpuCount": 1,
        "networkVolumeId": "lvy6yg6yo3",
        "cloudType": "SECURE",
        "volumeMountPath": "/workspace",
    }
}

print("📤 Request payload:")
print(json.dumps(variables, indent=2))

resp = requests.post(
    "https://api.runpod.io/graphql",
    json={"query": query, "variables": variables},
    headers={"Authorization": f"Bearer {API_KEY}"}
)

print("\n📥 Response:")
print(json.dumps(resp.json(), indent=2))
