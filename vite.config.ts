import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // GitHub Pages serves the app from /<repo>/ — set by the deploy workflow.
  base: process.env.BASE_PATH ?? "/",
  plugins: [react()],
  server: { port: 5180 },
  // `vite preview` behind a temporary tunnel (Cloudflare / Pinggy) for quick tests.
  preview: { port: 4180, allowedHosts: [".trycloudflare.com", ".pinggy.link", ".pinggy.net", ".pinggy-free.link"] },
});
