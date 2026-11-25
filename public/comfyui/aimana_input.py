"""Expose AIMANA-owned prompt and generation values to a ComfyUI workflow."""


class AimanaInput:
    CATEGORY = "AIMANA"
    FUNCTION = "values"
    RETURN_TYPES = ("STRING", "STRING", "INT", "INT", "INT", "INT", "FLOAT")
    RETURN_NAMES = ("positive", "negative", "seed", "width", "height", "steps", "cfg")

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "positive": ("STRING", {"multiline": True, "default": "", "disabled": True}),
            "negative": ("STRING", {"multiline": True, "default": "", "disabled": True}),
            "seed": ("INT", {"default": 0, "min": 0, "max": 9007199254740991, "disabled": True}),
            "width": ("INT", {"default": 1024, "min": 64, "max": 2048, "step": 16, "disabled": True}),
            "height": ("INT", {"default": 1024, "min": 64, "max": 2048, "step": 16, "disabled": True}),
            "steps": ("INT", {"default": 8, "min": 1, "max": 100, "disabled": True}),
            "cfg": ("FLOAT", {"default": 1, "min": 0, "max": 30, "step": 0.1, "disabled": True}),
        }}

    def values(self, positive, negative, seed, width, height, steps, cfg):
        return positive, negative, seed, width, height, steps, cfg


NODE_CLASS_MAPPINGS = {"AimanaInput": AimanaInput}
NODE_DISPLAY_NAME_MAPPINGS = {"AimanaInput": "AIMANA Input"}
