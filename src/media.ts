import MarkdownIt from "markdown-it";
import { type App, TFile } from "obsidian";
import type { AnkiClient } from "./anki";
import type { ParsedCard } from "./domain";
import { isExcludedDeck, readDeckProperty } from "./note-deck";

const mediaPattern = /!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]|!\[[^\]]*\]\(([^)]+)\)/giu;
const supportedMedia = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif|mp3|wav|m4a|ogg|flac|opus|mp4|webm|mov)$/i;
export function extractMediaPaths(markdown: string): string[] {
  return [...markdown.matchAll(mediaPattern)]
    .map((match) => (match[1] ?? match[2] ?? "").trim().replace(/^<|>$/g, ""))
    .map((path) => {
      try {
        return decodeURIComponent(path);
      } catch {
        return path;
      }
    })
    .filter((path) =>
      supportedMedia.test(path) && !/^(?:[a-z][a-z\d+.-]*:|[/\\]{2})/i.test(path.trim()),
    );
}
function base64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function resolveMedia(app: App, file: TFile, link: string): TFile | undefined {
  const cached = app.metadataCache.getFirstLinkpathDest(link, file.path);
  if (cached) return cached;

  // Obsidian's link cache can lag immediately after pasting an attachment.
  // Resolve the literal vault path, then fall back to an unambiguous basename.
  const normalized = link.replace(/^\.\//, "").replaceAll("\\", "/");
  const direct = app.vault.getAbstractFileByPath(normalized);
  if (direct instanceof TFile) return direct;
  if (normalized.includes("/")) return;
  const matches = app.vault
    .getFiles()
    .filter((candidate) => candidate.name === normalized.split("/").at(-1));
  return matches.length === 1 ? matches[0] : undefined;
}

export async function uploadMedia(
  app: App,
  anki: AnkiClient,
  file: TFile,
  cards: ParsedCard[],
): Promise<string[]> {
  const warnings: string[] = [];
  const paths = new Set<string>();
  for (const card of cards)
    for (const value of [card.front, card.back])
      for (const path of extractMediaPaths(value)) paths.add(path);
  for (const path of paths) {
    const asset = resolveMedia(app, file, path);
    if (!asset) {
      warnings.push(`Missing media: ${path}`);
      continue;
    }
    if (!supportedMedia.test(asset.name)) {
      warnings.push(`Skipped unsupported attachment: ${path}`);
      continue;
    }
    try {
      await anki.storeMediaFile(
        // Anki normalizes media filenames to lowercase. Use that canonical
        // name up front so rendered fields and the media collection agree on
        // case-sensitive platforms.
        asset.name.toLocaleLowerCase("en-US"),
        base64(await app.vault.readBinary(asset)),
      );
    } catch (error) {
      warnings.push(
        `Media ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return warnings;
}

const noteEmbed = /!\[\[([^\]|]+?)(?:\.md)?(?:#([^\]|]+))?(?:\|[^\]]+)?\]\]/giu;
const markdownParser = new MarkdownIt();

function section(markdown: string, heading: string, link: string): string {
  const body = markdown.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\n---[ \t]*(?:\r?\n|$)/, "");
  const tokens = markdownParser.parse(body, {});
  const headings = tokens.flatMap((token, index) => {
    if (token.type !== "heading_open" || token.level !== 0 || !token.map) return [];
    return [{
      title: tokens[index + 1]?.content.trim().toLowerCase(),
      level: Number(token.tag.slice(1)),
      start: token.map[0],
      end: token.map[1],
    }];
  });
  const matches = headings.filter((item) => item.title === heading.trim().toLowerCase());
  if (matches.length !== 1)
    throw new Error(`Missing or ambiguous embedded heading: ${link}#${heading}. Check the link before syncing.`);
  const target = matches[0]!;
  const next = headings.find((item) => item.start >= target.end && item.level <= target.level);
  return body.split(/\r?\n/).slice(target.end, next?.start).join("\n").trim();
}
export async function expandNoteEmbeds(
  app: App,
  file: TFile,
  cards: ParsedCard[],
): Promise<{ cards: ParsedCard[]; warnings: string[] }> {
  const warnings: string[] = [];
  const sources = new Map<TFile, string>();
  const sections = new Map<string, string>();
  const expanded = cards.map((card) => ({ ...card }));
  for (const card of expanded)
    for (const side of ["front", "back"] as const) {
      const value = card[side];
      const matches = [...value.matchAll(noteEmbed)];
      let result = value;
      for (const match of matches.reverse()) {
        const link = match[1];
        if (!link) continue;
        const target = app.metadataCache.getFirstLinkpathDest(
          link,
          file.path,
        );
        if (!target) {
          warnings.push(`Missing embedded note: ${link}`);
          continue;
        }
        if (target.extension !== "md") continue;
        let source = sources.get(target);
        if (source === undefined) {
          source = await app.vault.cachedRead(target);
          sources.set(target, source);
        }
        const excluded = isExcludedDeck(readDeckProperty(source));
        if (excluded) warnings.push(`Skipped excluded embedded note: ${link}`);
        let replacement = excluded ? "" : source;
        if (!excluded && match[2]) {
          const key = match[0];
          replacement = sections.get(key) ?? section(source, match[2], link);
          sections.set(key, replacement);
        }
        result =
          result.slice(0, match.index) +
          replacement +
          result.slice(match.index + match[0].length);
      }
      card[side] = result;
    }
  return { cards: expanded, warnings };
}
