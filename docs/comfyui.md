# Local ComfyUI

Run ComfyUI somewhere reachable from the AIMANA backend. The default address is `http://127.0.0.1:8188`, which works when both applications run on the same device. If ComfyUI runs on another device or container, set `COMFYUI_URL` in AIMANA’s root `.env` to its HTTP(S) origin, such as `http://192.168.1.50:8188`, then restart AIMANA’s backend. Configure ComfyUI to listen on an interface reachable by the backend and allow the connection through the host firewall. When `COMFYUI_URL` is unset, `COMFYUI_PORT` can change the localhost port.

1. In **Checkpoint Hub → ComfyUI Model Setup**, check the discovered files, then choose **Sync models to Checkpoint Hub** as an administrator.
2. Open **Generate Content → Image** and select the local workflow in the checkpoint picker. Enter your prompt, adjust its controls and click **Generate**.
3. The image appears in the Lab and its archive. AIMANA records the selected engine, prompt, ComfyUI job ID and settings used by the connected controls.

Sync lists model files discovered in ComfyUI. It creates a workflow for files that have a supported local recipe and shows whether each workflow is already in Checkpoint Hub, ready to sync or missing a required file or node. The Qwen Image 2.1 recipe uses `qwen_image_2.1_int8_convrot.safetensors`, `qwen3vl_8b_int8_convrot.safetensors` and `qwen_image_2.1_vae_bf16.safetensors`. AIMANA also recognizes the Z-Image Turbo combination of `z_image_turbo_bf16.safetensors`, `qwen_3_4b.safetensors` and `ae.safetensors`. See the [official Qwen Image 2.1 workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_qwen_image_2_1_t2i.json).

## Connect your own workflow

1. Download **AIMANA Input**, the UI package initializer and the UI lock extension from the Local ComfyUI dialog. Put `aimana_input.py` in your ComfyUI `custom_nodes` directory. Create `custom_nodes/aimana_input_web` and put both `__init__.py` and `aimana_input.js` in that folder. Restart ComfyUI to load the node and extension. The bundled workflows run directly from AIMANA without this editor step.
2. Add **AIMANA Input** to your graph. Connect its positive and negative string outputs to the text fields of the respective **CLIP Text Encode** nodes. Wire seed, steps and CFG to **KSampler**, and width and height to the empty latent. The prompt and generation widgets on AIMANA Input are disabled in ComfyUI because AIMANA supplies their values. The model loaders in this workflow determine which model the Hub entry uses.
3. Connect the decoded image to one **Save Image** node. Export the workflow in **API format**, then choose **Import API workflow** in the Hub. The filename supplies its display name. Import the same filename again to replace that entry.

The first version supports one PNG per run. It accepts AIMANA Input, the standard checkpoint or separate UNet/CLIP/VAE loaders, CLIP Text Encode, Conditioning Zero Out, Model Sampling Aura Flow, empty latent or empty SD3 latent, KSampler, VAE Decode and Save Image. An unsupported node produces an import error. The [example API workflow](../public/comfyui/z-image-turbo.api.json) shows the connections.

AIMANA submits the bound workflow to ComfyUI and retrieves the Save Image result for that specific job. If generation fails or times out, inspect the local ComfyUI queue history before retrying. [ComfyUI server API](https://docs.comfy.org/development/comfyui-server/comms_routes)
