import { parseYaml } from "obsidian";

export function readDeckProperty(source: string): unknown {
  const block = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(source);
  return block?.index === 0 ? parseYaml(block[1]!)?.["anki-deck"] : undefined;
}

export function isExcludedDeck(value: unknown): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "none";
}

export function resolveDeck(
  property: unknown,
  notePath: string,
  settings: { deck: string; folderDecks: boolean },
): string | undefined {
  if (isExcludedDeck(property)) return undefined;
  const explicit = typeof property === "string" ? property.trim() : "";
  if (explicit) return explicit;
  return settings.folderDecks
    ? notePath.replace(/\.md$/i, "").replaceAll("/", "::")
    : settings.deck;
}
