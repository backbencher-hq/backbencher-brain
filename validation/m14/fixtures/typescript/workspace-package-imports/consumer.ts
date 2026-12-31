// THE WORKSPACE-PACKAGE IMPORT CONSUMER (TS-A5-003, round 5).
//
// A monorepo member imports its OWN workspace package by name:
//   `import { helperUtil } from "@fixture/workspace-utils"`.
// That specifier is the project's own package (declared by the root package.json's `workspaces`
// field + packages/utils/package.json#name), NOT an external dependency. The fixture lives in a
// sub-directory with its own package.json so `findProjectRoot` lands on the workspace ROOT (the
// nearest package.json would be the member package dir in a real monorepo); the analyzer must
// climb to the workspace declaration and merge its members.
//
// THE CONTROL: `some-external-pkg` is genuinely external and keeps its external claim.
import { helperUtil } from "@fixture/workspace-utils";
import { extFn } from "some-external-pkg";

export function run(): number {
  return helperUtil("x").length + extFn();
}
