import {
  App,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem,
} from "obsidian";
import type AnkiForgePlugin from "./main";
export interface Settings {
  endpoint: string;
  deck: string;
  folderDecks: boolean;
  cardTag: string;
  context: boolean;
  defaultTag: string;
  inlineSeparator: string;
  reverseSeparator: string;
  syncOnClose: boolean;
  pullOnOpen: boolean;
  typeAnswers: boolean;
  noTypeTag: string;
}
export const DEFAULT_SETTINGS: Settings = {
  endpoint: "http://127.0.0.1:8765",
  deck: "Default",
  folderDecks: true,
  cardTag: "card",
  context: true,
  defaultTag: "obsidian",
  inlineSeparator: "::",
  reverseSeparator: ":::",
  syncOnClose: true,
  pullOnOpen: true,
  typeAnswers: false,
  noTypeTag: "no-type",
};

type TextSetting =
  | "endpoint"
  | "deck"
  | "cardTag"
  | "inlineSeparator"
  | "reverseSeparator"
  | "defaultTag"
  | "noTypeTag";
type ToggleSetting =
  | "folderDecks"
  | "context"
  | "syncOnClose"
  | "pullOnOpen"
  | "typeAnswers";

const controls = [
  { name: "AnkiConnect endpoint", type: "text", key: "endpoint" },
  { name: "Default deck", type: "text", key: "deck" },
  { name: "Use note paths for decks", type: "toggle", key: "folderDecks" },
  { name: "Include heading context", type: "toggle", key: "context" },
  {
    name: "Type answers in Anki",
    type: "toggle",
    key: "typeAnswers",
    desc: "Sync a note to apply this setting to all Anki Forge card templates, including existing cards.",
  },
  {
    name: "Typed answer exclusion tag",
    type: "text",
    key: "noTypeTag",
    desc: "Cards with this tag skip typed answers. The default is #no-type.",
  },
  { name: "Card tag", type: "text", key: "cardTag" },
  { name: "Inline separator", type: "text", key: "inlineSeparator" },
  { name: "Reversed separator", type: "text", key: "reverseSeparator" },
  { name: "Default Anki tag", type: "text", key: "defaultTag" },
  {
    name: "Automatically sync when leaving a note",
    type: "toggle",
    key: "syncOnClose",
    desc: "Syncs eligible notes after you switch away from them.",
  },
  {
    name: "Automatically pull when opening a note",
    type: "toggle",
    key: "pullOnOpen",
    desc: "Checks eligible notes for changes made in Anki.",
  },
] as const;

const normalizeText = (
  key: TextSetting,
  value: string,
  previous: string,
): string => {
  switch (key) {
    case "endpoint":
    case "defaultTag":
      return value.trim();
    case "deck":
      return value.trim() || "Default";
    case "noTypeTag":
      return value.trim().replace(/^#/, "").replaceAll("::", "/") || "no-type";
    case "cardTag":
      return value.trim() || "card";
    case "inlineSeparator":
    case "reverseSeparator":
      return value || previous;
  }
};

export class SettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: AnkiForgePlugin,
  ) {
    super(app, plugin);
  }
  getSettingDefinitions(): SettingDefinitionItem[] {
    return controls.map((row) => ({
      name: row.name,
      ...("desc" in row ? { desc: row.desc } : {}),
      control: { type: row.type, key: row.key },
    }));
  }
  getControlValue(key: string): unknown {
    return this.plugin.settings[key as keyof Settings];
  }
  async setControlValue(key: string, value: unknown): Promise<void> {
    if (typeof value === "string") {
      const textKey = key as TextSetting;
      this.plugin.settings[textKey] = normalizeText(
        textKey,
        value,
        this.plugin.settings[textKey],
      );
    } else if (typeof value === "boolean") {
      this.plugin.settings[key as ToggleSetting] = value;
    } else {
      return;
    }
    await this.plugin.saveSettings();
  }
  display() {
    this.containerEl.empty();
    for (const row of controls)
      if (row.type === "text") this.addText(row.name, row.key, "desc" in row ? row.desc : undefined);
      else this.addToggle(row.name, row.key, "desc" in row ? row.desc : undefined);
  }
  private addText(
    name: string,
    key: TextSetting,
    desc?: string,
  ) {
    const setting = new Setting(this.containerEl).setName(name);
    if (desc) setting.setDesc(desc);
    setting.addText((text) =>
      text.setValue(this.plugin.settings[key]).onChange(async (value) => {
        this.plugin.settings[key] = normalizeText(
          key,
          value,
          this.plugin.settings[key],
        );
        await this.plugin.saveSettings();
      }),
    );
  }
  private addToggle(
    name: string,
    key: ToggleSetting,
    desc?: string,
  ) {
    const setting = new Setting(this.containerEl).setName(name);
    if (desc) setting.setDesc(desc);
    setting.addToggle((toggle) =>
      toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
        this.plugin.settings[key] = value;
        await this.plugin.saveSettings();
      }),
    );
  }
}
