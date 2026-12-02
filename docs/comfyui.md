# Set up ComfyUI in AIMANA

[Back to the documentation index](./README.md)

ComfyUI runs the image model on your hardware. AIMANA submits the prompt, receives one PNG per run, and saves it to the Neural Archive with the workflow, job ID, and generation settings. Local generation requires no cloud API key or Pollinations credits. For jobs started in AIMANA, ComfyUI streams the PNG without writing it to its `output` or `temp` folder. This happens automatically when you select a registered ComfyUI workflow.

## Set up a new installation

### 1. Install AIMANA

If you already use AIMANA, start it and sign in as an administrator. Use a build that includes local ComfyUI generation and PNG streaming. For a new installation, install the prerequisites in the [AIMANA README](../README.md#how-to-run-the-application), then run these commands from the AIMANA project root:

```bash
npm run install:app
npm run setup:token
npm start
```

At the default port, open `http://127.0.0.1:3001/#/install`. Use the temporary token shown in your console to unlock setup, create your administrator account, and finalize the installation. See the [first-run checklist](./installation.md#clean-installation) for details. If PowerShell blocks `npm.ps1`, use `npm.cmd` in these commands.

### 2. Install and start ComfyUI

Install ComfyUI separately using the instructions for your hardware and operating system. Choose [Comfy Desktop](https://docs.comfy.org/installation/desktop/overview), [Windows Portable](https://docs.comfy.org/installation/comfyui_portable_windows), or [manual installation](https://docs.comfy.org/installation/manual_install). Start ComfyUI, open its interface, and note the server's address and port. For example, Windows Portable users with an NVIDIA GPU can run `run_nvidia_gpu.bat` from the extracted portable folder and open the address shown in its console.

Leave ComfyUI running while AIMANA generates images. The ComfyUI machine needs enough disk space for the model files and enough memory to run the model. Follow the ComfyUI instructions for your hardware.

### 3. Install one supported model

Choose one recipe to start. Download the exact files into the listed subfolders of the `models` directory used by your ComfyUI installation. Keep the filenames as listed. Restart ComfyUI after adding the files, then reopen the AIMANA setup dialog to refresh its model list.

| Workflow | `models/diffusion_models/` | `models/text_encoders/` | `models/vae/` |
| --- | --- | --- | --- |
| [Z-Image Turbo model files](https://huggingface.co/Comfy-Org/Z-Image-Turbo/tree/main/split_files) | `z_image_turbo_bf16.safetensors` | `qwen_3_4b.safetensors` | `ae.safetensors` |
| [Qwen Image 2.1 model files](https://huggingface.co/Comfy-Org/Qwen-Image-2.1/tree/main) | `qwen_image_2.1_int8_convrot.safetensors` or `qwen_image_2.1_bf16.safetensors` | `qwen3vl_8b_int8_convrot.safetensors` or `qwen3vl_8b_bf16.safetensors` | `qwen_image_2.1_vae_bf16.safetensors` |

Qwen Image 2.1 also requires the `TextEncodeQwenImage21` node. If the AIMANA model setup dialog reports it missing, update ComfyUI to a release that includes the node and restart it. See the [official Qwen Image 2.1 workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_qwen_image_2_1_t2i.json).

AIMANA also discovers files under `models/checkpoints/` and registers a generic workflow for them. Use a checkpoint that works with ComfyUI's standard checkpoint loader and text-to-image graph. A checkpoint can appear in the Hub before it has passed a generation test. Other standalone diffusion models may require a [compatible custom workflow](#connect-your-own-workflow).

### 4. Point AIMANA at ComfyUI

Sign in as an administrator and open **Checkpoint Hub → Configure ComfyUI**. This opens **Configure Intelligence → Network**. Enter the **Server URL**, click **Save connection**, then **Check Connection**. The check verifies that AIMANA can reach ComfyUI and open its image stream. Open **Workflows** to discover, sync, or import models. You can also open the same settings using **Configure** on a registered ComfyUI checkpoint.

The address is relative to the machine or container running the AIMANA backend. A saved address takes effect for new runs and overrides the server default. Clear the field and save to return to the default from `.env` in the AIMANA project root.

| Where ComfyUI runs | Server URL |
| --- | --- |
| Same machine, port `8188` | Leave the field blank to use the default, or enter `http://127.0.0.1:8188`. |
| Same machine, different port | Enter the actual origin, for example `http://127.0.0.1:8000` for the default [Comfy Desktop port](https://github.com/Comfy-Org/desktop/blob/main/src/constants.ts). |
| Another machine or container | Enter a reachable origin, for example `http://192.168.1.50:8188`. For containers, use a host or service address reachable from the AIMANA container. |

For the `.env` default, `COMFYUI_URL` takes precedence over `COMFYUI_PORT`. Use an HTTP(S) origin with no path, credentials, query, or fragment. For remote setups, configure ComfyUI to listen on a reachable interface and allow the connection through the host firewall. A reverse proxy must forward HTTP requests and support WebSocket upgrades on `/ws`. See the [AIMANA environment reference](./environment.md#ai-providers) and [ComfyUI server routes](https://docs.comfy.org/development/comfyui-server/comms_routes).

### 5. Verify the connection and streaming node

From the computer running AIMANA, open `http://127.0.0.1:8188/system_stats` and `http://127.0.0.1:8188/object_info/SaveImageWebsocket`. Substitute your actual ComfyUI origin. The first address should return JSON with server information. The second should return an object containing `SaveImageWebsocket`.

For example, from PowerShell on the AIMANA host:

```powershell
$comfy = 'http://127.0.0.1:8188'
Invoke-RestMethod "$comfy/system_stats" | Out-Null
(Invoke-RestMethod "$comfy/object_info/SaveImageWebsocket").PSObject.Properties.Name
```

The last command should print `SaveImageWebsocket`. If the node is missing, check the ComfyUI startup log and make sure it loads its [included `websocket_image_save.py` node](https://github.com/Comfy-Org/ComfyUI/blob/master/custom_nodes/websocket_image_save.py). If your distribution is missing the file, place that official file in a `custom_nodes` directory loaded by your ComfyUI installation. Restart ComfyUI and check again. If AIMANA runs in a container, test from its network as well.

### 6. Sync the workflow in AIMANA

1. Sign in to AIMANA as an administrator and open **Checkpoint Hub → Configure ComfyUI → Workflows**.
2. Look for your model. **Ready to sync** means AIMANA found a supported recipe. A **Missing** message names the file or node to install. **No bundled workflow** means that AIMANA sees the model file and needs a compatible workflow for it.
3. Click **Sync models to Checkpoint Hub**. Confirm that your model shows **In Checkpoint Hub**. Use **Show ComfyUI Models** in the Hub to find the registered entries.

Sync registers workflows in AIMANA. The model files stay on the ComfyUI machine. Run sync again after moving, adding, or removing models so AIMANA's list matches ComfyUI's installation.

### 7. Generate and confirm your first image

1. Open **Generate Content → Image** and select the registered ComfyUI workflow in the model picker.
2. Start with one prompt, such as `A small red ceramic cup on a white table, soft window light`. Keep the workflow's default steps and guidance for the first run. If you use custom dimensions, set each side to a multiple of 16 between 64 and 2048 pixels.
3. Click **Generate**. The first run can take longer while ComfyUI loads the model.
4. Confirm that the image appears in AIMANA and in the **Neural Archive**. Open the archived item to check the prompt and generation metadata. You can also check that the ComfyUI job completed in its queue history. A run streamed from AIMANA does not create a PNG in ComfyUI's output folder.

## Remove the connection from AIMANA

Sign in as an administrator, open **Checkpoint Hub → Configure ComfyUI → Network**, and select **Remove ComfyUI from AIMANA**. Confirm to remove the saved connection address and all synced and imported ComfyUI workflows from AIMANA. This does not delete ComfyUI, its model files, its normal output files, or images already saved in AIMANA's Neural Archive. You can continue to use ComfyUI directly as before.

If you installed the optional AIMANA Input node for custom workflows and no longer need it, stop ComfyUI, remove `aimana_input.py` and the `aimana_input_web` folder from the `custom_nodes` directory where you installed them, and restart ComfyUI. Workflows using that node will need to be edited before they can run. Leave other custom nodes and model files in place.

Removing the connection clears the saved address; it does not change `COMFYUI_URL` or `COMFYUI_PORT` in `.env`. The setup dialog can still use that server default if you reconnect later. To reconnect, configure the address and sync or import workflows again. Delete unwanted archived images separately in AIMANA.

## Bulk Studio

1. Open **Bulk Studio** and select the same ComfyUI workflow in its model picker.
2. In **Neural Queue**, enter one prompt per line in the text manifest. You can also use **JSON Manifest** for prompts with titles. Click **Inject to Registry** to add them to the queue.
3. Click **Run All**. Check the archive tray for completed images. AIMANA records each successful job's settings and ComfyUI job ID.

**Stop Pipeline** closes AIMANA's request for the job. A job already queued in ComfyUI may continue there, so check its queue before retrying.

## Edit with Qwen reference images

In the image Lab or Bulk Studio, select Qwen Image 2.1. In the left **Inference Console**, go to **Studio Config → Reference Image**, above **Aspect Ratio**. Use the existing image browser to click and upload, drag and drop, or select **From Projects** / **Browse Projects**. Attaching an image turns on **Use reference images**. Use up to ten PNG, JPEG, or WebP images. Large uploads are automatically resized before being saved as reference assets. At generation time, AIMANA prepares copies of project images to fit the 4 MB per-image and 20 MB total request limits, leaving existing project files unchanged. Resizing preserves aspect ratio and transparency, but can reduce resolution. Image format is detected from the file contents, so missing or incorrect file-type metadata does not reject valid images. AIMANA replaces any existing Qwen `images.image_*` workflow slots with the selected references for that run and clears them when **Use reference images** is off.

Put the image you want to edit first. Use `<image1>`, `<image2>`, and so on in your prompt. For example, `Change the sweater in <image1> to match the blue in <image2>.` With references enabled, Qwen derives the canvas from the first image unless you select **Custom** dimensions in AIMANA. Results are saved with the reference item IDs and the actual generated dimensions.

Added images stack below the upload area with their slot labels and thumbnails. Each card has **Replace**, **Remove**, and arrow controls for ordering. **Replace** opens the existing browser for one replacement image, including its upload option. Replacing keeps that slot's position. Removing or reordering images updates the slot numbers, so check any `<imageN>` references in your prompt. At ten images, you can still replace or remove a card. Switching references off keeps the stack visible for editing.

Turn off **Use reference images** to generate from text. AIMANA keeps the attachments in the open workspace and omits all image inputs from that run. The toggle applies to the job submitted by AIMANA. It does not edit an open ComfyUI canvas. Qwen's [native image-edit workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_qwen_image_2_1_image_edit.json) supplies the image inputs and edit canvas. Reference files are staged in ComfyUI's temporary folder. Generated PNGs still stream to the AIMANA archive.

## Connect your own workflow

Use this section if you need a workflow beyond the bundled recipes. For bundled workflows added by sync, skip the AIMANA Input editor installation.

1. In **Checkpoint Hub → Configure ComfyUI → Workflows**, download the **AIMANA Input** node, the UI package initializer, and the UI lock extension. Put them in a `custom_nodes` directory loaded by ComfyUI:

   ```text
   custom_nodes/
   ├── aimana_input.py
   └── aimana_input_web/
       ├── __init__.py
       └── aimana_input.js
   ```

2. Restart ComfyUI. Add exactly one **AIMANA Input** node to your graph. Connect its positive and negative outputs to the matching text inputs. Connect seed, steps, and CFG to **KSampler**, and width and height to the empty latent. AIMANA supplies these values when you run the workflow from AIMANA, so the corresponding widgets are locked in ComfyUI.
3. Connect the decoded image to exactly one **Save Image** node. Use ComfyUI's **Export (API)** or **Save (API Format)** option. See [ComfyUI's API export format](https://github.com/Comfy-Org/comfy-cli/blob/main/docs/json-output.md).
4. In AIMANA, reopen **Configure ComfyUI → Workflows**, choose **Import API workflow**, and select the exported JSON. The filename becomes the display name. Reimport with the same filename to update the entry.
5. Run a single prompt from the image Lab to verify the import. On submission, AIMANA supplies the inputs and replaces **Save Image** with **Save Image (Websocket)** for that run.

AIMANA imports supported text-to-image graphs. The positive prompt must reach the output node. Supported nodes include standard checkpoint or separate UNet, CLIP, and VAE loaders, CLIP Text Encode, `TextEncodeQwenImage21`, Conditioning Zero Out, Model Sampling Aura Flow, Empty Latent Image, Empty SD3 Latent Image, KSampler, VAE Decode, and Save Image. Imports are limited to 128 nodes and 256 KB. For Qwen references, import the supported base graph. AIMANA wires reference inputs when it submits the job. See the [Z-Image Turbo API example](../public/comfyui/z-image-turbo.api.json) or [Qwen Image 2.1 API example](../public/comfyui/qwen-image-2.1.api.json) for working connections.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| **Cannot reach ComfyUI** | Keep ComfyUI running. Check the saved server URL in **Configure Intelligence → Network** and verify `/system_stats` from the AIMANA host or container. |
| **Enable the Save Image (Websocket) node** | Check `/object_info/SaveImageWebsocket` and the ComfyUI startup log. Enable the official node and restart ComfyUI. |
| Model sync works, but AIMANA cannot open the image stream | Check that any reverse proxy supports WebSocket upgrades on `/ws`. A successful HTTP model lookup confirms only the HTTP connection. |
| **No bundled workflow** or **Missing** | Verify the exact filename and folder on the ComfyUI host. Install the required components or import a supported API graph, then refresh and sync as needed. For Qwen Image 2.1, check `TextEncodeQwenImage21`. |
| **ComfyUI rejected the workflow** | Check the ComfyUI console for the node or model error. Verify that the model files are present, the load nodes point to those files, and the selected graph matches your ComfyUI version. |
| Qwen Image 2.1 returns a blurry PNG | In **Neural Fine-Tuning**, start with **Steps = 25** and **Guidance (CFG) = 1**. One sampling step can produce an unfinished image even when ComfyUI reports success. |
| Generation fails or exceeds 15 minutes | Check ComfyUI's queue history and console before retrying. A prior job may still be running. For memory errors, try fewer pixels or a model that fits your hardware. |
| ComfyUI completed the job, but AIMANA has no archived image | Check AIMANA's error message and server logs, and verify that its storage volume is writable and has free space. Fix the archive issue before rerunning the prompt. Streamed jobs have no ComfyUI output file to recover. |
