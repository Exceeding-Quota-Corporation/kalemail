import { createSignal } from "solid-js";
import { commands } from "../lib/commands";

const [textOnlyMode, setTextOnlyModeInternal] = createSignal(false);
const [loadExternalImages, setLoadExternalImagesInternal] = createSignal(false);

export { textOnlyMode, loadExternalImages };

export async function initSettings() {
  const textOnly = await commands.getSetting("text_only_mode");
  if (textOnly === "true") setTextOnlyModeInternal(true);

  const extImages = await commands.getSetting("load_external_images");
  if (extImages === "true") setLoadExternalImagesInternal(true);
}

export async function setTextOnlyMode(value: boolean) {
  setTextOnlyModeInternal(value);
  await commands.setSetting("text_only_mode", value.toString());
}

export async function setLoadExternalImages(value: boolean) {
  setLoadExternalImagesInternal(value);
  await commands.setSetting("load_external_images", value.toString());
}
