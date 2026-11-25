import { app } from "../../scripts/app.js";

const managedInputs = new Set([
    "positive",
    "negative",
    "seed",
    "width",
    "height",
    "steps",
    "cfg",
    "control_after_generate",
]);

function disableAimanaControls(node) {
    for (const widget of node.widgets ?? []) {
        const widgetName = String(widget.name ?? "").toLowerCase().replace(/\s+/g, "_");
        if (!managedInputs.has(widgetName)) continue;

        widget.disabled = true;
        widget.options = { ...widget.options, disabled: true };
    }
}

app.registerExtension({
    name: "aimana.input.control-lock",

    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "AimanaInput") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onNodeCreated?.apply(this, arguments);
            disableAimanaControls(this);
            return result;
        };
    },
});
