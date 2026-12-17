import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: ["src/generated/**", ".next/**", "storage/**", "node_modules/**", "next-env.d.ts"] },
  {
    rules: {
      // Parâmetros exigidos por assinaturas (ex.: estado anterior de useActionState) começam com "_".
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
    },
  },
];

export default config;
