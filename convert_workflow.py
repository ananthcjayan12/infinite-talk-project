#!/usr/bin/env python3
"""
Convert ComfyUI UI workflow JSON to API format.
The API format uses node IDs as keys with just class_type and inputs.
"""
import json
import sys

def convert_to_api_format(ui_workflow: dict) -> dict:
    """Convert UI format workflow to API format."""
    api_workflow = {}
    
    # Build a map of node ID to node data
    node_map = {}
    for node in ui_workflow.get("nodes", []):
        node_map[node["id"]] = node
    
    # Build a map of link ID to (source_node_id, output_index)
    link_map = {}
    for link in ui_workflow.get("links", []):
        # link format: [link_id, source_node_id, source_output_idx, target_node_id, target_input_idx, type]
        link_id, source_node_id, source_output_idx, target_node_id, target_input_idx, link_type = link
        link_map[link_id] = (source_node_id, source_output_idx)
    
    # Convert each node
    for node in ui_workflow.get("nodes", []):
        node_id = str(node["id"])
        node_type = node.get("type", "")
        
        # Skip certain node types
        if node_type in ["Reroute", "Note", "PrimitiveNode"]:
            continue
            
        inputs = {}
        
        # Process widget values
        widgets_values = node.get("widgets_values", [])
        
        # Get input definitions from the node
        node_inputs = node.get("inputs", [])
        
        # For each input, check if it's linked or uses widget value
        for i, inp in enumerate(node_inputs):
            input_name = inp.get("name", f"input_{i}")
            link_id = inp.get("link")
            
            if link_id is not None and link_id in link_map:
                # This input is connected to another node
                source_node_id, source_output_idx = link_map[link_id]
                inputs[input_name] = [str(source_node_id), source_output_idx]
            elif "widget" in inp:
                # This input uses a widget value
                widget_name = inp["widget"]["name"]
                inputs[input_name] = widget_name
        
        # Add widget values as inputs
        # This is node-specific, so we need to handle common nodes
        if node_type == "LoadImage" and widgets_values:
            inputs["image"] = widgets_values[0] if len(widgets_values) > 0 else ""
        elif node_type == "LoadAudio" and widgets_values:
            inputs["audio"] = widgets_values[0] if len(widgets_values) > 0 else ""
        
        api_workflow[node_id] = {
            "class_type": node_type,
            "inputs": inputs
        }
    
    return api_workflow


def main():
    if len(sys.argv) < 2:
        print("Usage: python convert_workflow.py input.json [output.json]")
        sys.exit(1)
    
    input_file = sys.argv[1]
    output_file = sys.argv[2] if len(sys.argv) > 2 else "workflow_api.json"
    
    with open(input_file, "r") as f:
        ui_workflow = json.load(f)
    
    api_workflow = convert_to_api_format(ui_workflow)
    
    with open(output_file, "w") as f:
        json.dump(api_workflow, f, indent=2)
    
    print(f"Converted {input_file} to API format: {output_file}")
    print(f"Total nodes: {len(api_workflow)}")


if __name__ == "__main__":
    main()
