import type {
  MikroAssetRecord,
  MikroDeckRecord,
  MikroSlideRecord,
  SlideElement,
} from "../index.js";
import { addImageElementToActiveSlide, pasteElementsIntoActiveSlide } from "./deckMutations.js";
import {
  droppedImageFiles,
  droppedImageGeometry,
  hasDroppedImage,
  imageDialogSource,
  pasteActionFromEvent,
  pastedImageGeometry,
} from "./imageInsertion.js";

type ImageDialogElements = {
  slideCanvas: HTMLElement;
  imageDialog: HTMLDialogElement;
  imageFileInput: HTMLInputElement;
  imageUrlInput: HTMLInputElement;
};

type RenderOptions = {
  history?: boolean;
  inspector?: boolean;
  library?: boolean;
};

export type ClipboardImageControllerOptions = {
  commitDeckMutation: (
    result: MikroDeckRecord | { deck: MikroDeckRecord; selectedElementIds?: string[] } | null,
    options?: RenderOptions,
  ) => boolean;
  createDeckFromOutlineText: (markdown: string) => Promise<void>;
  createStoredImageAsset: (blob: Blob, originalName: string) => Promise<string>;
  deleteSelectedElement: () => void;
  elements: ImageDialogElements;
  formatError: (error: unknown, fallback: string) => string;
  getDeck: () => MikroDeckRecord | null;
  getSelectedElements: () => SlideElement[];
  getSlide: () => MikroSlideRecord | null;
  loadAsset: (assetId: string) => Promise<MikroAssetRecord | null>;
  looksLikeOutline: (text: string) => boolean;
  showToast: (message: string) => void;
};

export function createClipboardImageController(options: ClipboardImageControllerOptions) {
  let clipboardElements: SlideElement[] = [];

  async function materializeAssetElements(elements: SlideElement[], targetDeck: MikroDeckRecord) {
    const materialized: SlideElement[] = [];
    let failed = 0;

    for (const element of elements) {
      if (element.kind !== "image" || !element.src.startsWith("asset:")) {
        materialized.push(element);
        continue;
      }

      const assetId = element.src.slice("asset:".length);
      try {
        const asset = await options.loadAsset(assetId);
        if (!asset) {
          failed += 1;
          continue;
        }

        if (asset.deckId === targetDeck.id) {
          materialized.push(element);
          continue;
        }

        // Cross-deck paste: copy the asset bytes into the target deck so the pasted
        // element does not keep referencing (and leaking) the source deck's asset.
        const copiedSrc = await options.createStoredImageAsset(
          asset.data,
          asset.originalName || "image",
        );
        materialized.push({ ...element, src: copiedSrc });
      } catch {
        failed += 1;
      }
    }

    return { elements: materialized, failed };
  }

  function addImageToSlide(
    src: string,
    alt: string,
    geometry: Partial<Pick<SlideElement, "height" | "width" | "x" | "y">> = {},
  ) {
    const deck = options.getDeck();
    if (!deck) {
      return;
    }

    options.commitDeckMutation(addImageElementToActiveSlide(deck, src, alt, geometry));
  }

  const controller = {
    addImageToSlide,
    copySelectedElements() {
      const selected = options.getSelectedElements();
      if (selected.length === 0) {
        return;
      }

      clipboardElements = selected.map((element) => structuredClone(element));
      options.showToast(
        `${clipboardElements.length} object${clipboardElements.length === 1 ? "" : "s"} copied`,
      );
    },
    cutSelectedElements() {
      if (options.getSelectedElements().length === 0) {
        return;
      }

      controller.copySelectedElements();
      options.deleteSelectedElement();
    },
    async handlePaste(event: ClipboardEvent) {
      const action = pasteActionFromEvent(event, {
        hasClipboardElements: clipboardElements.length > 0,
        looksLikeOutline: options.looksLikeOutline,
      });
      if (action.kind === "ignore") {
        return;
      }

      if (action.kind === "outline") {
        event.preventDefault();
        await options.createDeckFromOutlineText(action.text);
        return;
      }

      if (action.kind === "paste-elements") {
        event.preventDefault();
        await controller.pasteElements();
        return;
      }

      const slide = options.getSlide();
      if (!options.getDeck() || !slide) {
        return;
      }

      event.preventDefault();
      let src = "";
      try {
        src = await options.createStoredImageAsset(action.file, action.alt);
      } catch (error) {
        options.showToast(options.formatError(error, "Could not store pasted image"));
        return;
      }
      addImageToSlide(src, action.alt, pastedImageGeometry);
      options.showToast("Image pasted");
    },
    hasClipboard() {
      return clipboardElements.length > 0;
    },
    handleDragOver(event: DragEvent) {
      if (!hasDroppedImage(event.dataTransfer)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
    },
    async handleDrop(event: DragEvent) {
      if (!hasDroppedImage(event.dataTransfer)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      const files = droppedImageFiles(event.dataTransfer);
      if (files.length === 0) {
        options.showToast("Drop image files to add them");
        return;
      }

      const rect = options.elements.slideCanvas.getBoundingClientRect();
      let inserted = 0;
      for (const file of files) {
        let src = "";
        try {
          src = await options.createStoredImageAsset(file, file.name);
        } catch (error) {
          options.showToast(options.formatError(error, "Could not store dropped image"));
          continue;
        }

        addImageToSlide(
          src,
          file.name,
          droppedImageGeometry(event.clientX, event.clientY, rect, inserted),
        );
        inserted += 1;
      }

      if (inserted > 0) {
        options.showToast(`${inserted} image${inserted === 1 ? "" : "s"} added`);
      }
    },
    async insertImageFromDialog() {
      const slide = options.getSlide();
      if (!options.getDeck() || !slide) {
        return;
      }

      const source = imageDialogSource(
        options.elements.imageFileInput.files?.[0] ?? null,
        options.elements.imageUrlInput.value,
      );
      if (source.kind === "missing") {
        options.showToast("Choose an image file or URL");
        return;
      }

      let src = source.kind === "url" ? source.src : "";
      const alt = source.kind === "file" ? source.file.name : "";
      if (source.kind === "file") {
        try {
          src = await options.createStoredImageAsset(source.file, source.file.name);
        } catch (error) {
          options.showToast(options.formatError(error, "Could not store image"));
          return;
        }
      }

      addImageToSlide(src, alt);
      options.elements.imageUrlInput.value = "";
      options.elements.imageFileInput.value = "";
      options.elements.imageDialog.close();
    },
    async pasteElements() {
      const deck = options.getDeck();
      if (!deck || clipboardElements.length === 0) {
        return;
      }

      const { elements, failed } = await materializeAssetElements(
        clipboardElements.map((element) => structuredClone(element)),
        deck,
      );
      if (elements.length === 0 && failed > 0) {
        options.showToast("Could not paste: the referenced images are missing");
        return;
      }
      if (failed > 0) {
        options.showToast(`${failed} image${failed === 1 ? "" : "s"} could not be copied`);
      }

      options.commitDeckMutation(pasteElementsIntoActiveSlide(deck, elements));
    },
  };

  return controller;
}
