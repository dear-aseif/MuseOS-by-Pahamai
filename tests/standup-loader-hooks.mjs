import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function resolveAlias(source, parent) {
  if (source === "next/server") {
    return pathToFileURL(
      path.join(root, "node_modules", "next", "server.js")
    ).href;
  }
  if (source.startsWith("@/")) {
    const base = path.join(root, "src", source.slice(2));
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      path.join(base, "index.ts"),
    ]) {
      try {
        return pathToFileURL(require.resolve(candidate)).href;
      } catch {
        // Coba ekstensi berikutnya.
      }
    }
  }
  if (source.startsWith(".")) {
    const base = path.resolve(path.dirname(fileURLToPath(parent)), source);
    for (const candidate of [`${base}.ts`, base]) {
      try {
        return pathToFileURL(require.resolve(candidate)).href;
      } catch {
        // Coba ekstensi berikutnya.
      }
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  const aliased = resolveAlias(specifier, context.parentURL ?? import.meta.url);
  if (aliased) return { url: aliased, shortCircuit: true };
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".ts") || url.endsWith(".tsx")) {
    const source = readFileSync(fileURLToPath(url), "utf8");
    const { transformSync } = await import("esbuild");
    return {
      format: "module",
      source: transformSync(source, {
        loader: url.endsWith(".tsx") ? "tsx" : "ts",
        format: "esm",
        target: "es2022",
        jsx: "automatic",
      }).code,
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
