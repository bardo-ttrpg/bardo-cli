---
name: effect-type-safety
description: "Audit TypeScript and Effect code for type safety and fix what it finds: any, casts, non-null assertions, loose unions and optionals, untyped errors, missing Schema validation at trust boundaries."
disable-model-invocation: true
---

# Effect type safety

The rules are in `AGENTS.md` under "TypeScript and Effect". This skill applies them to a whole scope.

## Scope

The caller's files, package or diff. Otherwise every package under `packages/`, one at a time, each its own pull request.

## Before changing anything

1. Read the installed versions in `package.json` and `pnpm-lock.yaml` (TypeScript, `effect`, `@effect/*`). Use that Effect major's documentation only (Context7, or the package's own docs); never mix v3 and v4 APIs.
2. Read `tsconfig.base.json` (the compiler flags), the package's `tsconfig.json` that extends it, `biome.json`, and the package's `AGENTS.md`.
3. Learn the package's existing Effect patterns (how commands load, decide and commit; how errors reach the output). Follow them; change no architecture and upgrade no dependency for this audit.

## What to look for

Search the scope, then judge each hit in its context; never replace mechanically.

- `any` (including `any[]`, `Promise<any>`, generics defaulting to `any`): a specific type, or `unknown` narrowed by a guard or a Schema.
- `{}`, `Object`, `Function` as types: the shape the code really expects, `object`, `Record<string, unknown>`, or an explicit signature.
- `as` casts, `as unknown as`, and `!`: remove, or replace with narrowing, `satisfies`, a discriminated union or a Schema decode. A cast stays only where it states a fact the code has already proved and the types cannot express (it silences nothing); give its reason in the pull request, never as a code comment, and pin the fact with a test where one can.
- `@ts-ignore`, `@ts-nocheck`: remove; `@ts-expect-error` only for an intended, explained error.
- Unions that admit impossible states, and optional fields hiding incomplete data: a discriminated union, or a required field.
- `switch` and match arms with no `never` check where a new variant should break the build.
- Effect: expected failures thrown, caught as untyped `Error`, or swallowed; defects treated as expected errors; error or requirement channels widened; Promise code mixed into an Effect pipeline without need. `never` in an error or requirement channel is correct when there is nothing to fail or provide.
- Trust boundaries without runtime validation: campaign files, JSON, CLI input, environment variables, child-process output, MCP requests. Decode `unknown` with Effect Schema and derive the type from the schema. Do not add schemas for internal values.
- Compiler flags not yet in `tsconfig.base.json` (for example `noImplicitReturns`, `noPropertyAccessFromIndexSignature`): recommend one only with the count of errors it raises, and enable it only when fixing them stays in scope.

## Each fix

1. Name the file and line, and why it is unsafe.
2. Make the smallest idiomatic change; behaviour stays the same.
3. Tests follow `AGENTS.md`. A change of runtime behaviour (a new decode, a new error) gets a runtime test written first and seen to fail. A type change that makes the compiler reject something it accepted gets a type test in the package's `test/` folder (`expectTypeOf`, or a `@ts-expect-error` line), written first and seen to fail under `pnpm typecheck`. A change that keeps behaviour is pinned as `AGENTS.md` says: `pnpm typecheck` for an edit compiling erases, which changes no built line; for anything else, a test that passes before and after and fails when the changed line is broken on purpose.
4. Never sacrifice readability for type-level cleverness, and add no abstraction the fix does not need.

## Done when

`pnpm typecheck`, `pnpm exec biome ci --error-on-warnings .` and the tests of the changed files pass, then the full check. Report:

- the issues fixed, by kind and count;
- the casts and `any` kept, each with its reason;
- the Effect changes, with the error and requirement types they preserve;
- the flags evaluated;
- what is left, and why.

Keep fixed issues apart from recommendations.
