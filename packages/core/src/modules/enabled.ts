import type { CampaignConfig } from "../campaign/config.ts";
import { type Refusal, refuse } from "../errors.ts";
import { withLanguageSeed } from "../languages/lexicon.ts";
import { MODULES, type ModuleId, type ModuleSpec } from "./modules.ts";

export const MODULE_IDS: readonly string[] = MODULES.map((m) => m.id);

/**
 * The modules a format-1 campaign (made before modules) has on: every module there was when
 * modules came (M7). A module added since starts off there too, as in any campaign.
 */
export const LEGACY_MODULE_IDS: readonly string[] = [
  "world",
  "calendar",
  "combat",
];

export const moduleSpec = (id: string): ModuleSpec | null =>
  MODULES.find((m) => m.id === id) ?? null;

/**
 * The modules that are on: a format-1 campaign (made before modules) has the legacy modules; a
 * format-2 one has the ones bardo.json names that this Bardo knows, in Bardo's order.
 */
export function modulesOn(config: CampaignConfig): readonly string[] {
  if (config.bardo === 1 || config.modules === undefined)
    return LEGACY_MODULE_IDS;
  const named = new Set(config.modules);
  return MODULE_IDS.filter((id) => named.has(id));
}

/** Whether a module (or the core, which is always on) is on in this campaign. */
export const isModuleOn = (config: CampaignConfig, id: ModuleId | "core") =>
  id === "core" || modulesOn(config).includes(id);

/** The module that owns the command typed after `bardo` (ModuleSpec.commands), or "core". */
export const commandModule = (command: string): ModuleId | "core" => {
  const words = command.split(" ");
  for (let n = words.length; n > 0; n--) {
    const owner = MODULES.find((m) =>
      m.commands.includes(words.slice(0, n).join(" ")),
    );
    if (owner) return owner.id;
  }
  return "core";
};

/** Ids bardo.json names that this Bardo does not know (a newer Bardo's, or a typo). */
export const unknownModules = (config: CampaignConfig): readonly string[] =>
  (config.modules ?? []).filter((id) => moduleSpec(id) === null);

/** The config at format 2 with these modules on, in Bardo's order (unknown ids it names are kept). */
export const withModules = (
  config: CampaignConfig,
  on: readonly string[],
): CampaignConfig => {
  const want = new Set(on);
  return {
    // switching the languages module on freezes the seed its words grow from
    ...(want.has("languages") ? withLanguageSeed(config) : config),
    bardo: config.bardo === 3 ? 3 : 2,
    modules: [
      ...MODULE_IDS.filter((id) => want.has(id)),
      ...unknownModules(config),
    ],
  };
};

/** The refusal for a command of a module that is off. */
export const moduleOffRefusal = (id: ModuleId): Refusal => {
  const m = moduleSpec(id);
  return refuse(
    "MODULE_OFF",
    `The ${m?.name ?? id} module is off in this campaign, so its commands are too. Its files are kept.`,
    `If the game needs it, switch it on: bardo module on ${id}`,
  );
};
