import { slugify, validCampaignName } from "@bardo/core";

/** What a person typed, as a campaign name and the folder it makes; null after two tries. */
export const chooseName = async (
  ask: (question: string) => Promise<string | null>,
) => {
  for (const _ of [0, 1]) {
    const line = await ask("What's your campaign called? ");
    if (line === null) return null;
    const name = line.trim();
    const slug = validCampaignName(name) ? slugify(name) : null;
    if (slug !== null) return { name, slug };
  }
  return null;
};
