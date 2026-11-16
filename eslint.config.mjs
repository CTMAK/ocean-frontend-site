import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTypescript from "eslint-config-next/typescript"

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores([
    ".next/**",
    "vendor/**",
    "public/packages/**",
    "public/terminal-assets/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".agents/**",
    ".codex/**"
  ])
])
