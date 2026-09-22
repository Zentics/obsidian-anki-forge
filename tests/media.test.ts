import { describe, expect, it } from "vitest";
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
});
