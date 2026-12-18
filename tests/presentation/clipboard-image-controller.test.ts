import {
  createImageElement,
  createTextElement,
  MikroDeck,
  type MikroDeckRecord,
} from "../../src/index.js";
import { createClipboardImageController } from "../../src/presentation/clipboardImageController.js";

function deckWithText() {
  const text = createTextElement({ id: "title", x: 10, y: 12 });
  return MikroDeck.create({
    slides: [{ ...MikroDeck.create({ title: "Base" }).toRecord().slides[0], elements: [text] }],
    title: "Clipboard",
  }).toRecord();
}

function input(value = "") {
  return {
    files: null as FileList | null,
    value,
  };
}

function harness(initialDeck: MikroDeckRecord = deckWithText()) {
  let deck = initialDeck;
  const toast: string[] = [];
  const outlineImports: string[] = [];
  const imageUrlInput = input();
  const imageFileInput = input();
  const imageDialog = { close: () => toast.push("dialog-closed") };
  const controller = createClipboardImageController({
    commitDeckMutation: (result) => {
      if (!result) {
        return false;
      }
      deck = "deck" in result ? result.deck : result;
      return true;
    },
    createDeckFromOutlineText: async (markdown) => {
      outlineImports.push(markdown);
    },
    createStoredImageAsset: async (_blob, originalName) => `asset:${originalName}`,
    deleteSelectedElement: () => {
      deck = {
        ...deck,
        slides: [
          {
            ...deck.slides[0],
            elements: deck.slides[0].elements.filter((element) => element.id !== "title"),
          },
        ],
      };
    },
    elements: {
      imageDialog: imageDialog as unknown as HTMLDialogElement,
      imageFileInput: imageFileInput as unknown as HTMLInputElement,
      imageUrlInput: imageUrlInput as unknown as HTMLInputElement,
      slideCanvas: {
        getBoundingClientRect: () => ({
          height: 500,
          left: 100,
          top: 50,
          width: 1000,
        }),
      } as unknown as HTMLElement,
    },
    formatError: (error, fallback) => (error instanceof Error ? error.message : fallback),
    getDeck: () => deck,
    getSelectedElements: () => deck.slides[0].elements.filter((element) => element.id === "title"),
    getSlide: () => deck.slides[0],
    loadAsset: async () => null,
    looksLikeOutline: (text) => text.startsWith("#"),
    showToast: (message) => toast.push(message),
  });

  return {
    controller,
    getDeck: () => deck,
    imageFileInput,
    imageUrlInput,
    outlineImports,
    toast,
  };
}

describe("clipboard image controller", () => {
  it("copies and pastes selected elements", async () => {
    const test = harness();

    test.controller.copySelectedElements();
    await test.controller.pasteElements();

    expect(test.controller.hasClipboard()).toBe(true);
    expect(test.getDeck().slides[0].elements).toHaveLength(2);
    expect(test.toast).toContain("1 object copied");
  });

  it("cuts selected elements through the supplied delete callback", () => {
    const test = harness();

    test.controller.cutSelectedElements();

    expect(test.getDeck().slides[0].elements).toEqual([]);
  });

  it("inserts URL and local file images from the dialog", async () => {
    const test = harness();
    test.imageUrlInput.value = " https://example.test/image.png ";

    await test.controller.insertImageFromDialog();

    expect(test.getDeck().slides[0].elements.at(-1)).toMatchObject({
      alt: "",
      kind: "image",
      src: "https://example.test/image.png",
    });
    expect(test.toast).toContain("dialog-closed");

    const file = new File(["image"], "catalog.png", { type: "image/png" });
    test.imageFileInput.files = [file] as unknown as FileList;

    await test.controller.insertImageFromDialog();

    expect(test.getDeck().slides[0].elements.at(-1)).toMatchObject({
      alt: "catalog.png",
      kind: "image",
      src: "asset:catalog.png",
    });
  });

  it("adds dropped image files at the drop location", async () => {
    const test = harness();
    const file = new File(["image"], "drop.png", { type: "image/png" });
    const dataTransfer = {
      dropEffect: "none",
      files: [file],
      items: [],
    };
    let prevented = false;

    test.controller.handleDragOver({
      dataTransfer,
      preventDefault: () => {
        prevented = true;
      },
      stopPropagation: () => undefined,
    } as unknown as DragEvent);

    expect(prevented).toBe(true);
    expect(dataTransfer.dropEffect).toBe("copy");

    await test.controller.handleDrop({
      clientX: 600,
      clientY: 300,
      dataTransfer,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    } as unknown as DragEvent);

    expect(test.getDeck().slides[0].elements.at(-1)).toMatchObject({
      alt: "drop.png",
      kind: "image",
      src: "asset:drop.png",
      x: 31,
      y: 28,
    });
    expect(test.toast).toContain("1 image added");
  });

  it("routes outline paste into outline import", async () => {
    const test = harness();
    let prevented = false;

    await test.controller.handlePaste({
      clipboardData: {
        getData: () => "# Deck\n\n## Slide",
      },
      preventDefault: () => {
        prevented = true;
      },
      target: null,
    } as unknown as ClipboardEvent);

    expect(prevented).toBe(true);
    expect(test.outlineImports).toEqual(["# Deck\n\n## Slide"]);
  });
});

describe("cross-deck paste", () => {
  it("copies foreign asset bytes into the target deck instead of referencing them", async () => {
    const foreignImage = createImageElement({ id: "img", src: "asset:foreign-asset" });
    const initialDeck = MikroDeck.create({
      title: "Target",
      slides: [
        {
          ...MikroDeck.create({ title: "Base" }).toRecord().slides[0],
          id: "slide_target",
          elements: [foreignImage],
        },
      ],
    }).toRecord();
    // The pasted element claims to belong to the target deck's selection, but its
    // asset lives in a different deck and must be re-embedded on paste.
    const deck = { ...initialDeck, id: "deck_target" };
    let currentDeck = deck;
    const copied: string[] = [];
    const controller = createClipboardImageController({
      commitDeckMutation: (result) => {
        if (!result) {
          return false;
        }
        currentDeck = "deck" in result ? result.deck : result;
        return true;
      },
      createDeckFromOutlineText: async () => undefined,
      createStoredImageAsset: async (_blob, originalName) => {
        copied.push(originalName);
        return "asset:copied-into-target";
      },
      deleteSelectedElement: () => undefined,
      elements: {
        imageDialog: {} as unknown as HTMLDialogElement,
        imageFileInput: input() as unknown as HTMLInputElement,
        imageUrlInput: input() as unknown as HTMLInputElement,
        slideCanvas: {
          getBoundingClientRect: () => ({ height: 500, left: 100, top: 50, width: 1000 }),
        } as unknown as HTMLElement,
      },
      formatError: (error, fallback) => (error instanceof Error ? error.message : fallback),
      getDeck: () => currentDeck,
      getSelectedElements: () =>
        currentDeck.slides[0].elements.filter((element) => element.id === "img"),
      getSlide: () => currentDeck.slides[0],
      loadAsset: async (assetId: string) =>
        assetId === "foreign-asset"
          ? {
              id: "foreign-asset",
              deckId: "deck_source",
              kind: "image",
              mediaType: "image/png",
              data: new Blob(["foreign"], { type: "image/png" }),
              originalName: "foreign.png",
              originalSrc: "",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          : null,
      looksLikeOutline: () => false,
      showToast: () => undefined,
    });

    controller.copySelectedElements();
    await controller.pasteElements();

    expect(copied).toEqual(["foreign.png"]);
    expect(currentDeck.slides[0].elements.map((element) => element.id)).toContain("img");
    const pasted = currentDeck.slides[0].elements.filter((element) => element.kind === "image");
    expect(pasted.some((element) => element.src === "asset:copied-into-target")).toBe(true);
  });
});
