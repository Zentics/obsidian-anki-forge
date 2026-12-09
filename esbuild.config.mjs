import esbuild from "esbuild";
import { readFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import process from "node:process";

const builtins = [
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
];

const production = process.argv[2] === "production";
const licenses = production
  ? await Promise.all(["LICENSE", "THIRD_PARTY_NOTICES"].map((file) => readFile(file, "utf8")))
  : [];
const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  banner: production ? { js: `/*!\n${licenses.join("\n").replaceAll("*/", "* /")}\n*/` } : undefined,
  external: ["obsidian", "electron", ...builtins],
  format: "cjs",
  target: "es2022",
  logLevel: "info",
  minify: production,
  sourcemap: production ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
});

if (production) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
