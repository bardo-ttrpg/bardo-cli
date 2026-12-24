import { expect, it } from "vitest";
import { turnKey } from "../src/server.ts";

it("keeps folders that differ only in case apart where the file system does", () => {
  expect(turnKey("/c/Road", "linux")).not.toBe(turnKey("/c/road", "linux"));
  expect(turnKey("/c/Road", "darwin")).toBe(turnKey("/c/road", "darwin"));
});
