# Anki Forge

This unofficial fork of [Anki Forge by wavey](https://github.com/keptan/obsidian-anki) adds multiline card syntax, direct links back to a card's question, underlined text, and decks based on note paths. It is distributed under the [MIT License](LICENSE).

For contributions, see [CONTRIBUTING.md](CONTRIBUTING.md). Please use fictional examples in issues and pull requests.

Write flashcards naturally in Obsidian and study them in Anki.

Anki Forge finds cards in your Markdown notes, shows you what will change, and sends them to Anki. You can keep your explanations, images, tags, headings, and source material together in Obsidian while Anki handles review scheduling.

## Why Anki Forge?

- Write cards without leaving your notes.
- Preview every create, update, and deletion before it reaches Anki.
- Edit cards in Obsidian or Anki and safely bring changes back.
- Include images, audio, Markdown formatting, math, code, and embedded notes.
- Keep cards organized with note tags, folder-based decks, and frontmatter.

## Changes in this fork

| Version | Changes |
| --- | --- |
| 0.1.15 | Stop sync for missing or ambiguous embedded headings, validate media file types, and avoid repeated reads and unnecessary uploads. |
| 0.1.14 | Skip typed answers on individual cards with a configurable tag, or for a whole note with `anki-type-answer: false`. |
| 0.1.13 | Enable **Type answers in Anki** to type an answer before revealing it during review. |
| 0.1.12 | **Open source note** jumps to the card's question in Obsidian. Existing links can be refreshed through the sync preview. |
| 0.1.11 | End a question with `::` to put its answer on the following lines. Inline cards and `#card` still work. |
| 0.1.10 | Added bare `<u>` underline formatting, sync eligibility by default, note-path decks, `anki-deck: none` to exclude a note, and the target deck in the sync preview. Updated build dependencies and bundled third-party license notices. |

## What you need

- Obsidian 1.5.0 or newer on desktop
- [Anki](https://apps.ankiweb.net/)
- The [AnkiConnect](https://ankiweb.net/shared/info/2055492159) Anki add-on

Anki must be open while syncing. Anki Forge connects to AnkiConnect at `http://127.0.0.1:8765` by default.

## Installation

1. If you already use Anki Forge, back up your Anki collection and your vault’s `.obsidian/plugins/anki-forge/` directory. Remove the original repository from BRAT’s managed list if present.
2. In Obsidian, open **BRAT → Add Beta Plugin**, enter `Zentics/obsidian-anki-forge`, and select its release.
3. Enable Anki Forge if needed. Open Anki with AnkiConnect enabled and preview a sync with a small test note.

The fork shares the original `anki-forge` plugin ID and reuses its settings and card mappings.

For a manual installation, download `main.js` and `manifest.json` from the latest GitHub release. Put them in `<your vault>/.obsidian/plugins/anki-forge/`, then reload Obsidian.

Release files include signed GitHub build-provenance attestations. After downloading them, verify each file with the [GitHub CLI](https://cli.github.com/):

```sh
gh attestation verify main.js --repo Zentics/obsidian-anki-forge
gh attestation verify manifest.json --repo Zentics/obsidian-anki-forge
```

## Your first cards

The simplest card uses two colons:

```markdown
What is the powerhouse of the cell?::The mitochondrion
```

For a card that should be tested in both directions, use three colons:

```markdown
bonjour:::hello
```

Highlights and braces create cloze cards:

```markdown
The ==mitochondrion== is the powerhouse of the cell.
Water freezes at {0°C}.
The heart has {1:four} chambers and {2:two} atria.
```

For a multiline answer, end the question with `::`. You can leave a blank
line before the answer:

```markdown
What are the three goals of information security?::

- Confidentiality
- Integrity
- Availability
```

The `#card` syntax also supports multiline answers:

```markdown
Why do leaves look green? #card
Chlorophyll absorbs mostly red and blue light, while reflecting green light.
```

Before its first sync, a blank line after the answer starts ends a multiline card. A heading or another card also ends the answer. The first sync adds
the card's `^af-...` block ID, which then becomes its authoritative endpoint.
That lets later edits pulled from Anki safely contain multiple lines or
paragraphs:

```markdown
Why do leaves look green? #card
Chlorophyll absorbs mostly red and blue light.

Leaves reflect more green light than other visible wavelengths.
^af-k3f8x2m1qz
```

Keep the generated block ID directly beneath the complete answer and avoid
editing or copying it by hand.

Add ordinary Obsidian tags anywhere on the card and Anki Forge will carry them into Anki:

```markdown
What does DNA stand for?::Deoxyribonucleic acid #biology #genetics
```

## Choosing a deck

Every Markdown note is eligible by default. A note with cards uses its path relative to the vault root, including its filename without `.md`. For example, `Study/Biology/Cells.md` becomes `Study::Biology::Cells` in Anki.

An explicit `anki-deck` property overrides that path:

```yaml
---
anki-deck: Biology
---
```

Set `anki-deck: none` to skip a note in manual and automatic sync and omit its content when another card embeds it. Cards previously synced from that note stay in Anki. Turn off **Use note paths for decks** to use the configured default deck for notes without an override.

## Syncing

Open the command palette and choose one of these commands:

- **Sync current note to Anki**
- **Sync eligible notes in current folder**
- **Sync all eligible notes**

The sync preview shows the target Anki deck and the number of cards to create, update, or delete. Nothing is applied until you approve it.

In Anki, **Open source note** opens Obsidian at the question for that card.
Keep Anki Forge enabled in Obsidian so it can resolve the card's block ID.
For existing cards, run a sync and approve the source-link updates in the
preview. These updates reuse the existing Anki notes.

Anki Forge can also sync an eligible note when you leave it and check for Anki edits when you open it. Both behaviors can be turned off in settings.

## Typing answers in Anki

Turn on **Type answers in Anki** in the Obsidian plugin settings, then sync a
note with Anki open. The setting applies to all Anki Forge templates, including
existing cards, even when their content has not changed. The same steps apply
when turning the setting off. The templates change in place and keep your
existing cards and review history.

Anki's native typing field accepts a single line. You can answer in your own
words. Anki displays a text comparison when you reveal the answer, and you
still choose the review rating yourself. The text you type is not synced back
to Obsidian.

To hide the input on one card, put `#no-type` on its question or inline
answer. Change the tag under **Typed answer exclusion tag** in settings.

```markdown
What is an attestation?::A written confirmation. #no-type
```

To hide the input on every card in a note, set the Boolean property
`anki-type-answer` to false:

```yaml
---
anki-type-answer: false
---
```

Sync each affected note and approve the changes to apply or remove its
overrides on existing Anki cards. The cards continue to sync and retain their
review history. Notes without an override follow the global setting.

## Editing cards later

On the first sync, Anki Forge adds a small block ID below each card:

```markdown
What is the powerhouse of the cell?::The mitochondrion
^af-k3f8x2m1qz
```

That ID connects the Markdown card to the correct Anki note. It is normal Obsidian block-ID syntax. You can move the card around, but avoid editing or copying its `^af-...` line by hand.

If only Obsidian changed, the next sync updates Anki. If only Anki changed, Anki Forge can update the Markdown. If both changed, it shows both versions and asks which one you want to keep.

If a tracked note was deleted in Anki, Anki Forge keeps your Markdown text and visually strikes it through instead of silently deleting it.

## Media and formatting

Cards can contain common Markdown formatting, links, code blocks, math, images, and audio. Local media is copied into Anki's media collection during sync.

Use `<u>underlined text</u>` to underline text in Anki. The tags must be bare, without attributes. Inside code spans or when escaped, the tags appear as text.

Embedded Markdown notes are expanded into the card. You can embed a whole note or one section:

```markdown
![[Cell biology]]
![[Cell biology#Mitochondria]]
```

If a linked section is missing or ambiguous, sync stops for that note. Fix the heading link and sync again. Anki Forge reads local image, audio and video attachments for new or updated card content. When replacing a media file in place, change its filename and update the link to trigger a fresh upload.

Missing media or failed cards appear in a report. One bad card does not stop unrelated cards from syncing.

## Settings

You can configure:

- The AnkiConnect address
- The default deck and **Use note paths for decks**
- Default Anki tags
- Inline and reversed-card separators
- Heading context on cards
- Automatic sync when leaving a note, independently toggleable
- Automatic pulling of Anki edits when opening a note, independently toggleable

## Privacy

Anki Forge sends card text, embedded content, tags, deck names and local media to the configured AnkiConnect endpoint. The source link includes the vault name and relative note path. External images can contact their hosts when a card is displayed. It has no accounts, telemetry, analytics, advertising, or payment features. Its card mappings and settings stay in Obsidian's local plugin data.

## Development

```sh
npm ci
npm run check
```

`npm run check` runs the test suite, TypeScript checks, and the production build. The finished plugin files are written to `dist/`.

See [Sync architecture](ARCHITECTURE.md) for the data flow and safety invariants.

## License

[MIT](LICENSE)
