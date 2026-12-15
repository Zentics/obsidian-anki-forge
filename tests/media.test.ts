import { describe, expect, it, vi } from "vitest";
import { parseYaml } from "obsidian";
import { parseMarkdown } from "../src/parser";
import { expandNoteEmbeds, extractMediaPaths, uploadMedia } from "../src/media";

describe("note embed preparation", () => {
  it("expands a copy while preserving the authored card", async () => {
    const cards = parseMarkdown("Q::![[Answer]]\n^af-key\n").cards;
    const app = {
      metadataCache: {
        getFirstLinkpathDest: () => ({ extension: "md" }),
      },
      vault: { cachedRead: async () => "Expanded answer" },
    };

    const prepared = await expandNoteEmbeds(app as never, { path: "note.md" } as never, cards);

    expect(cards[0]?.back).toBe("![[Answer]]");
    expect(prepared.cards[0]?.back).toBe("Expanded answer");
    expect(prepared.warnings).toEqual([]);
  });

  it("omits an embedded note marked as excluded", async () => {
    vi.mocked(parseYaml).mockReturnValueOnce({ "anki-deck": "none" });
    const cards = parseMarkdown("Q::Before ![[Private note]] after").cards;
    const app = {
      metadataCache: { getFirstLinkpathDest: () => ({ extension: "md" }) },
      vault: { cachedRead: async () => "---\nanki-deck: none\n---\nPrivate content" },
    };

    const prepared = await expandNoteEmbeds(app as never, { path: "note.md" } as never, cards);

    expect(prepared.cards[0]?.back).toBe("Before  after");
    expect(prepared.warnings).toEqual(["Skipped excluded embedded note: Private note"]);
  });
});

describe("sync privacy", () => {
  it("rejects missing and ambiguous section links", async () => {
    const cards = parseMarkdown("Q::![[Topic#Summary]]").cards;
    for (const source of ["# Other\nPrivate", "# Summary\nA\n# Summary\nB"]) {
      const app = {
        metadataCache: { getFirstLinkpathDest: () => ({ extension: "md" }) },
        vault: { cachedRead: async () => source },
      };
      await expect(expandNoteEmbeds(app as never, {} as never, cards))
        .rejects.toThrow("Topic#Summary");
    }
  });

  it("reads a repeated embed once and stops at the next heading", async () => {
    const cards = parseMarkdown("Q::![[Topic#Summary]]\nR::![[Topic#Summary]]").cards;
    const target = { extension: "md" };
    const cachedRead = vi.fn(async () => "# Summary\nPublic\n  # Other\nPrivate");
    const app = {
      metadataCache: { getFirstLinkpathDest: () => target },
      vault: { cachedRead },
    };
    const result = await expandNoteEmbeds(app as never, {} as never, cards);
    expect(result.cards.map((card) => card.back)).toEqual(["Public", "Public"]);
    expect(cachedRead).toHaveBeenCalledTimes(1);
  });

  it("checks the requested path and the resolved attachment before reading", async () => {
    expect(extractMediaPaths("![](notes.md) ![](data.json) ![](photo.PNG)")).toEqual(["photo.PNG"]);
    const readBinary = vi.fn();
    const app = {
      metadataCache: { getFirstLinkpathDest: () => ({ name: "notes.md" }) },
      vault: { readBinary },
    };
    const cards = parseMarkdown("Q::![](photo.png)").cards;
    const warnings = await uploadMedia(app as never, {} as never, {} as never, cards);
    expect(warnings).toHaveLength(1);
    expect(readBinary).not.toHaveBeenCalled();
  });
});
