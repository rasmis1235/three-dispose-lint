import { lintSource } from "./analyzer.js";

/**
 * Minimal zero-dependency ESLint plugin adapter for flat or legacy configs:
 * ```js
 * import { eslintPlugin } from "three-dispose-lint";
 * export default [{ plugins: { "three-dispose": eslintPlugin }, rules: { "three-dispose/no-leaked-disposables": "warn" } }];
 * ```
 */
export const eslintPlugin = {
  meta: {
    name: "three-dispose-lint",
    version: "0.1.0",
  },
  rules: {
    "no-leaked-disposables": {
      meta: {
        type: "problem",
        docs: {
          description: "Warn when Three.js GPU resources are allocated without .dispose() cleanup",
        },
        schema: [],
      },
      create(context: {
        filename?: string;
        getFilename?: () => string;
        sourceCode?: { text: string };
        getSourceCode?: () => { text: string };
        report: (desc: { loc: { line: number; column: number }; message: string }) => void;
      }) {
        return {
          "Program:exit"() {
            const filename = context.filename ?? context.getFilename?.() ?? "file.ts";
            const text = context.sourceCode?.text ?? context.getSourceCode?.().text ?? "";
            if (!text) return;
            for (const f of lintSource(text, filename)) {
              context.report({
                loc: { line: f.line, column: Math.max(0, f.column - 1) },
                message: `[${f.ruleId}] ${f.message} ${f.hint}`,
              });
            }
          },
        };
      },
    },
  },
};
