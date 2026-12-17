import { defineConfig } from "vite";

// GitHub Pages serves this project under /MongoliaMapV2/; local dev stays at /.
export default defineConfig(({ command }) => ({
  base: command === "build" ? (process.env.BASE_PATH ?? "/MongoliaMapV2/") : "/",
}));
