import { describe, expect, it } from "vitest";
import { resolveDeck } from "../src/note-deck";

const settings = { deck: "Default", folderDecks: true };

describe("note deck selection", () => {
  it("uses each vault-relative path component, including the note name", () => {
    expect(resolveDeck(undefined, "Study/Unit 1/1. Overview.md", settings))
      .toBe("Study::Unit 1::1. Overview");
    expect(resolveDeck("", "Overview.md", settings)).toBe("Overview");
  });

  it("respects explicit deck names and the existing default deck setting", () => {
    expect(resolveDeck(" Biology::Cells ", "Overview.md", settings))
      .toBe("Biology::Cells");
    expect(resolveDeck(undefined, "Study/Overview.md", { ...settings, folderDecks: false }))
      .toBe("Default");
  });

  it("excludes notes even when path-based decks are turned off", () => {
    expect(resolveDeck(" None ", "Overview.md", settings)).toBeUndefined();
    expect(resolveDeck("none", "Overview.md", { ...settings, folderDecks: false }))
      .toBeUndefined();
  });
});
