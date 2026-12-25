// The skills: bardo-gm (the entry) and one per task, generated from the guide's own constants
// (src/templates/skills.ts). Each committed file must equal the generated one; the Claude plugin
// folder's copies are frozen (its directory listing is under appeal) and are pinned by hash.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  agentsGuide,
  INSTALL_POINTER,
  skillGuide,
  TOPICS,
} from "../src/templates/guide.ts";
import {
  skills as generated,
  hardRulesDigest,
  ROUTES,
  skillHardRules,
} from "../src/templates/skills.ts";
import { walked } from "./command-tree.ts";

const root = (rel: string) =>
  fileURLToPath(new URL(`../../../${rel}`, import.meta.url));
const PLUGIN_SKILL = root("plugins/bardo/skills/bardo-gm/SKILL.md");
const all = generated();
const entry = all[0];
if (entry === undefined) throw new Error("no entry skill");
const skill = entry.text;
const frontMatter = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? "";
const body = skill.slice(skill.indexOf("\n---\n", 4) + 5);
const headings = (s: string) => s.split("\n").filter((l) => /^## /.test(l));
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const sha = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

const spansOf = (text: string) => [
  ...[...text.matchAll(/`(bardo [^`]+)`/g)].map((m) => m[1] ?? ""),
  ...[...text.matchAll(/^bardo .+$/gm)].map((m) => m[0]),
];
const GLOBAL_FLAGS = ["json", "campaign", "help"];
/** Why a `bardo ...` span names something the CLI lacks, or undefined. */
const problem = (span: string, tree: ReturnType<typeof walked>) => {
  const words = span.split(/\s+/).slice(1);
  let path = "";
  let i = 0;
  for (; i < words.length; i++) {
    const w = words[i] ?? "";
    const next = path ? `${path} ${w}` : w;
    if (!tree.has(next)) break;
    path = next;
  }
  const rest = words[i];
  const hasSubs = [...tree.keys()].some((k) =>
    path ? k.startsWith(`${path} `) : k !== "",
  );
  if (path === "") {
    return rest !== undefined && /^[a-z]/.test(rest)
      ? `no command ${rest}`
      : undefined;
  }
  if (path === "guide") {
    if (rest && /^[a-z]/.test(rest) && !TOPICS.includes(rest))
      return `no topic ${rest}`;
  } else if (hasSubs && rest && /^[a-z]/.test(rest))
    return `no subcommand ${rest} of ${path}`;
  const known = new Set(tree.get(path)?.keys() ?? []);
  for (const f of span.matchAll(/--([a-z][a-z-]*)/g))
    if (!known.has(f[1] ?? "") && !GLOBAL_FLAGS.includes(f[1] ?? ""))
      return `--${f[1]} is not a flag of ${path}`;
  return undefined;
};

describe("the skills as a set", () => {
  it("are the committed files, byte for byte (run `pnpm gen:skill` after editing the guide)", () => {
    for (const { name, text } of all)
      expect(readFileSync(root(`skills/${name}/SKILL.md`), "utf8"), name).toBe(
        text,
      );
  });
  it("are bardo-gm and the router's six tasks, no more", () => {
    expect(all.map((s) => s.name)).toEqual([
      "bardo-gm",
      ...ROUTES.map((r) => r[0]),
    ]);
  });
  it("leave the Claude plugin folder as it was: its skills are pinned by hash", () => {
    expect(readFileSync(PLUGIN_SKILL, "utf8")).toBe(
      skillGuide(INSTALL_POINTER),
    );
    expect(sha(PLUGIN_SKILL)).toBe(
      "45fa4ba979d7863c43492eab3108f1679cabb2c23651b1902a03319b34324c0c",
    );
    expect(sha(root("plugins/bardo/skills/new-game/SKILL.md"))).toBe(
      "5fe74bafea27e772266d2657613e017d4d731f83600144315ea36112fd4b251f",
    );
  });
  it("have a name equal to the folder, a short third-person description with `Use when`, and a licence", () => {
    for (const { name, text } of all) {
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
      expect(fm, name).toMatch(new RegExp(`^name: ${name}$`, "m"));
      const d = /^description: (.+)$/m.exec(fm)?.[1] ?? "";
      expect(d.length, name).toBeLessThan(name === "bardo-gm" ? 1025 : 300);
      expect(d, name).toMatch(/Use when|when running|Use for/);
      expect(d, name).toMatch(/Bardo|bardo/);
      if (name !== "bardo-gm") expect(d, name).not.toMatch(/\b(I|you|your)\b/i);
      expect(d, name).not.toMatch(/: /);
      expect(fm, name).toMatch(/^license: MIT$/m);
    }
  });
  it("stay short: the entry 1,000 words, each task skill 600", () => {
    for (const { name, text } of all) {
      expect(words(text), name).toBeLessThanOrEqual(
        name === "bardo-gm" ? 1000 : 600,
      );
      expect(text.split("\n").length, name).toBeLessThanOrEqual(120);
    }
  });
  it("open each task skill with the same hard-rules digest, before any step", () => {
    for (const { name, text } of all.slice(1)) {
      const b = text.slice(text.indexOf("\n---\n", 4) + 5);
      expect(headings(b)[0], name).toBe("## Hard rules, short form");
      expect(b, name).toContain(hardRulesDigest);
      expect(b.indexOf(hardRulesDigest), name).toBeLessThan(
        b.indexOf("\n## ", b.indexOf(hardRulesDigest)) + 1,
      );
    }
  });
  it("keep the digest true to the five hard rules: each line holds its rule's anchors", () => {
    const rules = agentsGuide("X")
      .split("## Hard rules")[1]
      ?.split("\n## ")[0]
      ?.split(/\n(?=\d\. )/)
      .filter((r) => /^\d\. /.test(r));
    const lines = hardRulesDigest.split("\n").filter((l) => /^\d\. /.test(l));
    expect(rules?.length).toBe(5);
    expect(lines.length).toBe(5);
    const anchors = [
      [
        "`bardo` commands",
        "no shell loops, chains or variables",
        "your own file tools",
        "`ls`",
      ],
      ["`bardo roll`", "ask the player", "named check", "exact rule"],
      ["`--gm`", "`--gm-reply`", "`shown_as`"],
      ["Never act, speak or think for the player's characters"],
      ["session zero", "`bardo pause`"],
    ];
    anchors.forEach((list, i) => {
      for (const a of list) {
        expect(rules?.[i]?.toLowerCase(), a).toContain(
          a.toLowerCase().replace("hold ", ""),
        );
        expect(lines[i]?.toLowerCase(), a).toContain(a.toLowerCase());
      }
    });
  });
  it("route to skills that exist, and to topics `bardo guide` has", () => {
    for (const [name, topic] of ROUTES) {
      expect(all.map((s) => s.name)).toContain(name);
      expect(TOPICS).toContain(topic);
      expect(body).toContain(`| \`${name}\` | \`bardo guide ${topic}\` |`);
    }
  });
  it("name only commands, flags and guide topics the CLI has", () => {
    const tree = walked();
    for (const { name, text } of all)
      for (const span of spansOf(text))
        expect(problem(span, tree), `${name}: ${span}`).toBeUndefined();
  });
  it("catches a made-up subcommand or flag: the whole path must exist, flags belong to that command", () => {
    const tree = walked();
    expect(problem("bardo session start", tree)).toBeUndefined();
    expect(problem("bardo session finish", tree)).toMatch(/finish/);
    expect(problem("bardo setup answer <id> --nope", tree)).toMatch(/--nope/);
    expect(problem("bardo guide nope", tree)).toMatch(/nope/);
    expect(problem("bardo nope", tree)).toMatch(/nope/);
  });
  it("give a plain roll and a named check as alternatives, not as steps in turn", () => {
    const text =
      all.find((s) => s.name === "bardo-rolls-and-rules")?.text ?? "";
    expect(text).toContain("Then take step 2 or step 3, never both");
  });
  it('every see "<section>" names a heading in the same skill', () => {
    for (const { name, text } of all)
      for (const m of text.matchAll(/see "([^"]+)"/g))
        expect(
          headings(text).map((h) => h.slice(3)),
          `${name}: see "${m[1]}"`,
        ).toContain(m[1]);
    expect(skill).toContain("`bardo guide rolls`");
    expect(skill).toContain("`bardo guide safety`");
  });
  it("tell session zero to read one guide topic per step, name the commands that make rules and tables, and put `setup done` last", () => {
    const text = all.find((s) => s.name === "bardo-session-zero")?.text ?? "";
    expect(text).toMatch(/only the topic the step needs/);
    for (const c of [
      "bardo rules add",
      "bardo rules approve",
      "bardo table add",
      "bardo create",
      "bardo limits`",
    ])
      expect(text, c).toContain(c);
    expect(text).toMatch(/Never edit `rules\/`, `tables\/`/);
    expect(text).toMatch(/Record each limit once/);
    const at = (x: string) => text.indexOf(x);
    expect(at("wait for their yes")).toBeLessThan(at("bardo setup done`."));
    expect(at("bardo rules approve")).toBeLessThan(
      at("Only then run `bardo setup done`"),
    );
  });
  it("new-campaign says init makes a subfolder to cd into, and secrets calls SECRET_STILL_HIDDEN a warning", () => {
    const t = (n: string) => all.find((s) => s.name === n)?.text ?? "";
    expect(t("bardo-new-campaign")).toMatch(/new subfolder/);
    expect(t("bardo-new-campaign")).toMatch(/`cd` into that folder/);
    expect(t("bardo-new-campaign")).toMatch(
      /next time they open their agent in that folder/,
    );
    expect(t("bardo-secrets")).toMatch(/warns `SECRET_STILL_HIDDEN`/);
    expect(t("bardo-secrets")).not.toMatch(/refus[^.]*SECRET_STILL_HIDDEN/);
  });
});

describe("skills/bardo-gm/SKILL.md", () => {
  it("says how to install Bardo for a beginner: tell the player, wait, run the official installer, never pnpm add first", () => {
    const stepOf = (text: string, n: number) =>
      new RegExp(
        `${n}\\. \\*\\*No \`bardo\` command\\*\\*: (.*(?:\\n {3}- .*)*)`,
      ).exec(text)?.[1] ??
      /No `bardo` command: (.*(?:\n {3}- .*)*)/.exec(text)?.[1] ??
      "";
    for (const text of [skill, skillGuide(INSTALL_POINTER)]) {
      const step = stepOf(text, 5);
      expect(step).toContain("https://bardo.gg");
      expect(step).toMatch(/^tell the player/);
      expect(step).not.toMatch(/pnpm add|npm i|npm install/);
      for (const line of step.split("\n"))
        expect(line.length).toBeLessThan(300);
    }
    const step = stepOf(skill, 5);
    expect(step).toContain("curl -fsSL https://bardo.gg/install.sh | sh");
    expect(step).toContain("irm https://bardo.gg/install.ps1 | iex");
    // the command is Claude Code's plugin only: other agents get the installer
    expect(step).not.toContain("/bardo:new-game");
    expect(stepOf(skillGuide(INSTALL_POINTER), 5)).toMatch(
      /In Claude Code, .*\/bardo:new-game/,
    );
  });
  it("has Agent Skills front matter: name bardo-gm and a description that says when to use it", () => {
    expect(frontMatter).toMatch(/^name: bardo-gm$/m);
    const description = /^description: (.+)$/m.exec(frontMatter)?.[1] ?? "";
    expect(description).toMatch(
      /when running a tabletop RPG campaign folder that has bardo\.json/,
    );
    expect(description).toMatch(
      /when the user asks you to be their Game Master with Bardo/,
    );
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(frontMatter.split("\n").map((l) => l.split(":")[0])).toEqual([
      "name",
      "description",
      "license",
      "compatibility",
    ]);
  });
  it("is campaign-independent: no campaign name, no campaign title", () => {
    expect(skill).not.toMatch(/Game Master guide: /);
    expect(skill).not.toMatch(/this tabletop RPG campaign/);
  });
  it("puts the hard rules first, then the first steps in start order, then the router", () => {
    const h = headings(body);
    expect(h).toEqual(["## Hard rules", "## First steps", "## Task skills"]);
    const order = [
      "--version",
      "bardo check",
      "bardo guide --without",
      "bardo setup --all",
      "bardo brief --gm",
      "bardo session start",
    ];
    const at = order.map((c) =>
      body.indexOf(c, body.indexOf("## First steps")),
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at.every((i) => i > 0)).toBe(true);
    const i = body.indexOf("## First steps");
    const first = body.slice(i, body.indexOf("\n## ", i + 3));
    expect(first).toMatch(/`bardo\.json`/);
    expect(first).toMatch(/`bardo init/);
    expect(first).toMatch(/offer/i);
  });
  it("carries the guide's hard rules word for word, and sends the agent to bardo guide for the rest", () => {
    const guide = agentsGuide("X");
    const i = guide.indexOf("## Hard rules");
    const rules = guide.slice(i, guide.indexOf("\n## ", i + 3)).trimEnd();
    expect(body).toContain(skillHardRules);
    expect(skillHardRules).not.toContain(`see "`);
    expect(rules).toContain(`see "Safety"`);
    // the rest of the core comes from bardo guide, unless AGENTS.md (the same text) is loaded:
    // the core is never read twice
    expect(body).toMatch(
      /`AGENTS\.md` \("Game Master guide"\) is loaded or the task skills below are installed/,
    );
    expect(body).toMatch(/Otherwise run `bardo guide --without-hard-rules`/);
    expect(body).toContain("`bardo guide <topic>`");
    // only the hard rules: the rest of the core stays out of the skill
    for (const h of headings(guide).filter((x) => x !== "## Hard rules"))
      expect(body, h).not.toContain(h);
  });
  it("is a fraction of the guide it sends the agent to", () => {
    expect(Buffer.byteLength(skill)).toBeLessThan(7 * 1024);
  });
  it("gives no content guidance of any kind", () => {
    for (const { text } of all)
      expect(text).not.toMatch(
        /\b(content warning|mature|violence|explicit|appropriate|family-friendly|tone of|should feel|lines and veils|safety tools?|x-card)\b/i,
      );
  });
});
