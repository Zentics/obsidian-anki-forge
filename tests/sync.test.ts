import { describe, expect, it } from "vitest";
import { AnkiError, type AnkiNote } from "../src/anki";
import type { PluginState } from "../src/domain";
import { findForgeMarkers, parseMarkdown } from "../src/parser";
import { fingerprint, snapshot } from "../src/render";
import { isZeroingPlan, planSync, SyncEngine } from "../src/sync";
import { commitSyncResult } from "../src/state";

describe("sync planning", () => {
  it("separates creates, updates, unchanged, and removals", () => {
    const cards = parseMarkdown(
      "Same::A\n^af-same\nChanged::B\n^af-changed\nNew::C\n^af-new\n",
    ).cards;
    const state: PluginState = {
      version: 1,
      cards: {
        same: { noteId: 1, fingerprint: fingerprint(cards[0]!) },
        changed: { noteId: 2, fingerprint: "old" },
        gone: { noteId: 3, fingerprint: "old" },
      },
    };
    const note = (noteId: number): AnkiNote => ({
      noteId,
      modelName: "",
      tags: [],
      fields: {},
    });
    const plan = planSync(
      cards,
      state,
      new Map([
        [1, note(1)],
        [2, note(2)],
        [3, note(3)],
      ]),
    );
    expect(plan.unchanged).toBe(1);
    expect(plan.update.map((x) => x.noteId)).toEqual([2]);
    expect(plan.create.map((x) => x.key)).toEqual(["new"]);
    expect(plan.remove).toEqual([3]);
  });
  it("upgrades old source links in place without rewriting the card or its deck", async () => {
    const cards = parseMarkdown("First?::A\n^af-first\nSecond?::B\n^af-second\n").cards;
    const sourceLink = "obsidian://open?vault=Study%20Vault&file=Folder%2FNote.md";
    const state: PluginState = {
      version: 1,
      cards: {
        first: { noteId: 7, fingerprint: fingerprint(cards[0]!), deck: "Study" },
        second: { noteId: 8, fingerprint: fingerprint(cards[1]!), deck: "Study" },
      },
    };
    const existing = new Map<number, AnkiNote>(cards.map((_, index) => {
      const noteId = 7 + index;
      return [noteId, {
        noteId,
        modelName: "Anki Forge Basic",
        tags: [],
        fields: { Extra: { value: `<a href="${sourceLink}">Open source note</a>` } },
      }];
    }));
    const plan = planSync(cards, state, existing, "Folder/Note.md", "Study", new Set(), sourceLink);
    expect(plan.create).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.update.map(({ noteId, fieldsOnly }) => [noteId, Boolean(fieldsOnly?.Extra)])).toEqual([[7, true], [8, true]]);

    const anki = {
      updateNoteFields: async (noteId: number, fields: Record<string, string>) => {
        expect(Object.keys(fields)).toEqual(["Extra"]);
        const key = noteId === 7 ? "first" : "second";
        expect(fields.Extra).toContain(
          `obsidian://anki-forge-open-card?vault=Study%20Vault&amp;file=Folder%2FNote.md&amp;key=${key}`,
        );
        existing.get(noteId)!.fields.Extra = { value: fields.Extra! };
      },
      deleteNotes: async (ids: number[]) => expect(ids).toEqual([]),
    };
    const result = await new SyncEngine(anki as never).apply(plan, "Study", sourceLink);
    expect(result.summary).toMatchObject({ updated: 2, failures: [] });
    expect(planSync(cards, state, existing, "Folder/Note.md", "Study", new Set(), sourceLink).unchanged).toBe(2);
  });
  it("never deletes state owned by another file", () => {
    const state: PluginState = {
      version: 1,
      cards: { other: { noteId: 99, fingerprint: "x", filePath: "other.md" } },
    };
    expect(planSync([], state, new Map(), "current.md").remove).toEqual([]);
  });
  it("identifies a plan that deletes every card owned by a file", () => {
    const state: PluginState = {
      version: 1,
      cards: {
        one: { noteId: 1, fingerprint: "x", filePath: "note.md" },
        two: { noteId: 2, fingerprint: "x", filePath: "note.md" },
      },
    };
    const plan = planSync([], state, new Map(), "note.md");
    expect(plan.remove).toEqual([1, 2]);
    expect(isZeroingPlan(plan)).toBe(true);
  });
  it("does not delete a note while its marker remains in the source", () => {
    const state: PluginState = {
      version: 1,
      cards: { key: { noteId: 4, fingerprint: "old", filePath: "note.md" } },
    };
    const source = "Text the parser cannot recognize\n^af-key\n";
    expect(planSync([], state, new Map(), "note.md", "Default", findForgeMarkers(source)).remove)
      .toEqual([]);
    expect(planSync([], state, new Map(), "note.md", "Default", findForgeMarkers("")).remove)
      .toEqual([4]);
  });
  it("plans an update when only the destination deck changes", () => {
    const card = parseMarkdown("Question::Answer\n^af-key\n").cards[0]!;
    const state: PluginState = {
      version: 1,
      cards: {
        key: {
          noteId: 7,
          fingerprint: fingerprint(card),
          deck: "Old",
          filePath: "note.md",
        },
      },
    };
    const existing = new Map<number, AnkiNote>([
      [7, { noteId: 7, modelName: "", tags: [], fields: {} }],
    ]);
    const plan = planSync([card], state, existing, "note.md", "New");
    expect(plan.update.map((item) => item.noteId)).toEqual([7]);
  });
});

describe("typed answers", () => {
  it("updates existing templates in both directions and for cloze without recreating cards", async () => {
    const models = new Map<string, Record<string, { Front: string; Back: string }>>([
      ["Anki Forge Basic (reversed)", {
        "Front / Back": { Front: "{{Front}}", Back: "{{Back}}" },
        "Back / Front": { Front: "{{Back}}", Back: "{{Front}}" },
      }],
      ["Anki Forge Cloze", { Cloze: { Front: "{{cloze:Cloze}}", Back: "{{cloze:Cloze}}" } }],
    ]);
    const updateModelTemplates = async (name: string, updates: Record<string, { Front: string; Back: string }>) => {
      Object.assign(models.get(name)!, updates);
    };
    const addedFields = new Set<string>();
    const anki = {
      modelFieldNames: async (name: string) => addedFields.has(name) ? ["ForgeNoType"] : [],
      modelFieldAdd: async (name: string, field: string) => {
        expect(field).toBe("ForgeNoType");
        expect(addedFields.has(name)).toBe(false);
        addedFields.add(name);
      },
      modelNames: async () => [...models.keys()],
      modelTemplates: async (name: string) => models.get(name)!,
      updateModelTemplates,
    };
    const original = JSON.stringify([...models]);
    await new SyncEngine(anki as never, true).syncAnswerMode();
    const templates = JSON.stringify([...models]);
    expect(addedFields.size).toBe(2);
    expect(templates.match(/\{\{\^ForgeNoType\}\}/g)).toHaveLength(6);
    expect(templates.match(/\{\{type:Back\}\}/g)).toHaveLength(2);
    expect(templates.match(/\{\{type:Front\}\}/g)).toHaveLength(2);
    expect(templates.match(/\{\{type:cloze:Cloze\}\}/g)).toHaveLength(2);
    await new SyncEngine(anki as never, true).syncAnswerMode();
    expect(JSON.stringify([...models])).toBe(templates);
    await new SyncEngine(anki as never).syncAnswerMode();
    expect(JSON.stringify([...models])).toBe(original);
  });

  it("writes and clears the override on the existing Anki note without changing card contents", async () => {
    const card = parseMarkdown("Q::A\n^af-existing\n").cards[0]!;
    const state: PluginState = {
      version: 1,
      cards: { existing: { noteId: 7, fingerprint: fingerprint(card), deck: "Study" } },
    };
    const note: AnkiNote = { noteId: 7, modelName: "Anki Forge Basic", tags: [], fields: {} };
    const existing = new Map([[7, note]]);
    const anki = {
      updateNoteFields: async (id: number, fields: Record<string, string>) => {
        expect(id).toBe(7);
        expect(Object.keys(fields)).toEqual(["ForgeNoType"]);
        note.fields.ForgeNoType = { value: fields.ForgeNoType! };
      },
      deleteNotes: async (ids: number[]) => expect(ids).toEqual([]),
    };
    const engine = new SyncEngine(anki as never, true);
    for (const excluded of [true, false]) {
      const overrides = new Set(excluded ? [card] : []);
      const plan = planSync([card], state, existing, "Study.md", "Study", new Set(), undefined, overrides);
      expect(plan.create).toEqual([]);
      expect(plan.remove).toEqual([]);
      expect((await engine.apply(plan, "Study", "")).summary).toMatchObject({ updated: 1, failures: [] });
      expect(note.fields.ForgeNoType?.value).toBe(excluded ? "1" : "");
      expect(planSync([card], state, existing, "Study.md", "Study", new Set(), undefined, overrides).unchanged).toBe(1);
    }
  });
});

describe("fault isolation", () => {
  it("marks a timed out creation as uncertain so its key can be reconciled", async () => {
    const cards = parseMarkdown("Q::A\n^af-timeout\n").cards;
    const fake = {
      modelNames: async () => [],
      createModel: async () => 1,
      createDeck: async () => 1,
      addNote: async () => { throw new AnkiError("Timed out after 10000ms", "addNote", true); },
      deleteNotes: async () => null,
    };
    const result = await new SyncEngine(fake as never).apply(
      { cards, create: cards, update: [], remove: [], unchanged: 0 },
      "Default",
      "source",
    );

    expect(result.summary.uncertainKeys).toEqual(["timeout"]);
    expect(result.succeeded).toEqual([]);
  });

  it("stores the authored card separately from expanded embed content", async () => {
    const authored = parseMarkdown("Q::![[Answer]]\n^af-embed\n").cards[0]!;
    const expanded = { ...authored, back: "Expanded answer" };
    const fake = {
      modelNames: async () => [],
      createModel: async () => 1,
      createDeck: async () => 1,
      addNote: async () => 42,
      deleteNotes: async () => null,
    };
    const state = createStateForTest();

    const result = await new SyncEngine(fake as never).apply(
      { cards: [expanded], create: [expanded], update: [], remove: [], unchanged: 0 },
      "Default",
      "source",
    );
    commitSyncResult(state, result, "Default", "note.md", new Map([["embed", snapshot(authored)]]));

    expect(state.cards.embed?.source?.back).toBe("![[Answer]]");
    expect(state.cards.embed?.remote?.back).toBe("Expanded answer");
  });

  it("preserves user-defined fields on Forge note models", async () => {
    const cards = parseMarkdown("Question::Answer\n^af-safe\n").cards;
    const removed: string[] = [];
    const fake = {
      modelNames: async () => ["Anki Forge Basic"],
      modelFieldNames: async () => [
        "Front",
        "Back",
        "Extra",
        "ForgeKey",
        "Mnemonic",
      ],
      modelFieldAdd: async () => null,
      modelFieldRemove: async (_model: string, field: string) => {
        removed.push(field);
        return null;
      },
      modelFieldReposition: async () => null,
      updateModelTemplates: async () => null,
      updateModelStyling: async () => null,
      createModel: async () => 1,
      createDeck: async () => 1,
      addNote: async () => 42,
      deleteNotes: async () => null,
    };

    await new SyncEngine(fake as never).apply(
      { cards, create: cards, update: [], remove: [], unchanged: 0 },
      "Default",
      "source",
    );

    expect(removed).toEqual([]);
  });

  it("continues creating cards after a duplicate is rejected", async () => {
    const cards = parseMarkdown(
      "Duplicate::A\n^af-dup\nValid::B\n^af-ok\n",
    ).cards;
    const fake = {
      modelNames: async () => [
        "Anki Forge Basic",
        "Anki Forge Basic (reversed)",
        "Anki Forge Cloze",
      ],
      modelFieldNames: async () => [
        "Front",
        "Back",
        "Text",
        "Extra",
        "ForgeKey",
        "ForgeMarkdown",
      ],
      modelFieldAdd: async () => null,
      modelFieldRemove: async () => null,
      modelFieldReposition: async () => null,
      updateModelTemplates: async () => null,
      updateModelStyling: async () => null,
      createModel: async () => 1,
      createDeck: async () => 1,
      addNote: async (note: { fields: Record<string, string> }) =>
        note.fields.Front?.includes("Duplicate") ? null : 42,
      canAddNotesWithErrorDetail: async () => [
        { canAdd: false, error: "duplicate" },
      ],
      multi: async () => [],
      deleteNotes: async () => null,
      findCards: async () => [],
      changeDeck: async () => null,
    };
    const state: PluginState = { version: 1, cards: {} };
    const result = await new SyncEngine(fake as never).apply(
      { cards, create: cards, update: [], remove: [], unchanged: 0 },
      "Default",
      "source",
      ["obsidian"],
    );
    commitSyncResult(state, result, "Default", "", new Map());
    expect(result.summary.created).toBe(1);
    expect(result.summary.failures).toHaveLength(1);
    expect(state.cards.ok?.noteId).toBe(42);
  });
  it("does not record a failed update as synchronized", async () => {
    const cards = parseMarkdown(
      "Broken::A\n^af-broken\nValid::B\n^af-valid\n",
    ).cards;
    const note = (noteId: number): AnkiNote => ({
      noteId,
      modelName: "Anki Forge Basic",
      tags: [],
      fields: {},
      cards: [],
    });
    const fake = {
      modelNames: async () => ["Anki Forge Basic"],
      modelFieldNames: async () => ["Front", "Back", "Extra", "ForgeKey"],
      modelFieldAdd: async () => null,
      modelFieldRemove: async () => null,
      modelFieldReposition: async () => null,
      updateModelTemplates: async () => null,
      updateModelStyling: async () => null,
      createModel: async () => 1,
      createDeck: async () => 1,
      updateNoteFields: async (id: number) => {
        if (id === 1) throw new Error("bad field");
        return null;
      },
      addTags: async () => null,
      removeTags: async () => null,
      findCards: async () => [],
      changeDeck: async () => null,
      deleteNotes: async () => null,
    };
    const state: PluginState = {
      version: 1,
      cards: {
        broken: { noteId: 1, fingerprint: "old" },
        valid: { noteId: 2, fingerprint: "old" },
      },
    };
    const result = await new SyncEngine(fake as never).apply(
      {
        cards,
        create: [],
        update: [
          { card: cards[0]!, noteId: 1, existing: note(1) },
          { card: cards[1]!, noteId: 2, existing: note(2) },
        ],
        remove: [],
        unchanged: 0,
      },
      "Default",
      "source",
    );
    commitSyncResult(state, result, "Default", "", new Map());
    expect(result.summary.updated).toBe(1);
    expect(result.summary.failures).toEqual(["Line 1: bad field"]);
    expect(state.cards.broken?.fingerprint).toBe("old");
    expect(state.cards.valid?.fingerprint).toBe(fingerprint(cards[1]!));
  });
  it("retains mappings when Anki deletion fails after an update", async () => {
    const card = parseMarkdown("Q::New\n^af-keep\n").cards[0]!;
    const state: PluginState = {
      version: 1,
      cards: {
        keep: { noteId: 1, fingerprint: "old" },
        gone: { noteId: 2, fingerprint: "old" },
      },
    };
    const fake = {
      modelNames: async () => [],
      createModel: async () => 1,
      createDeck: async () => 1,
      updateNoteFields: async () => null,
      addTags: async () => null,
      removeTags: async () => null,
      changeDeck: async () => null,
      deleteNotes: async () => { throw new Error("Anki unavailable"); },
    };
    const result = await new SyncEngine(fake as never).apply(
      {
        cards: [card], create: [],
        update: [{ card, noteId: 1, existing: { noteId: 1, modelName: "", tags: [], fields: {}, cards: [] } }],
        remove: [2], unchanged: 0,
      },
      "Default",
      "source",
    );

    commitSyncResult(state, result, "Default", "note.md", new Map());
    expect(state.cards.keep?.fingerprint).toBe(fingerprint(card));
    expect(state.cards.gone?.noteId).toBe(2);
    expect(result.summary.deleted).toBe(0);
    expect(result.summary.failures).toContain("Deleting Anki notes: Anki unavailable");
  });
  it("does not silently update a reversed card on a basic Anki model", async () => {
    const card = parseMarkdown("Q:::A\n^af-key\n").cards[0]!;
    const fake = {
      modelNames: async () => [],
      createModel: async () => 1,
      createDeck: async () => 1,
      updateNoteFields: async () => { throw new Error("should not update"); },
      deleteNotes: async () => null,
    };
    const result = await new SyncEngine(fake as never).apply(
      {
        cards: [card], create: [],
        update: [{ card, noteId: 1, existing: { noteId: 1, modelName: "Anki Forge Basic", tags: [], fields: {} } }],
        remove: [], unchanged: 0,
      },
      "Default",
      "source",
    );
    expect(result.succeeded).toEqual([]);
    expect(result.summary.failures[0]).toContain("Anki note model migration");
  });
});

function createStateForTest(): PluginState {
  return { version: 1, cards: {} };
}
