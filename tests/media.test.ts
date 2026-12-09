import { describe, expect, it, vi } from "vitest";
import { parseYaml } from "obsidian";
import { parseMarkdown } from "../src/parser";
import { expandNoteEmbeds } from "../src/media";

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
