import { LintReport } from "./types.js";

export type OutputFormat = "pretty" | "json" | "github" | "markdown";

export function formatReport(report: LintReport, format: OutputFormat): string {
  if (format === "json") {
    return JSON.stringify(report, null, 2);
  }

  if (format === "github") {
    return report.findings
      .map(
        (f) =>
          `::${f.severity} file=${f.file},line=${f.line},col=${f.column}::[${f.ruleId}] ${f.message} ${f.hint}`
      )
      .join("\n");
  }

  if (format === "markdown") {
    if (report.findings.length === 0) {
      return `Scanned ${report.filesScanned} file(s): 0 Three.js GPU disposal issues found.`;
    }
    const rows = [
      "| File | Line | Rule | Severity | Resource | Message |",
      "|---|---:|---|---|---|---|",
      ...report.findings.map(
        (f) => `| ${f.file} | ${f.line} | ${f.ruleId} | ${f.severity} | ${f.resourceType} | ${f.message} |`
      ),
    ];
    return rows.join("\n");
  }

  if (report.findings.length === 0) {
    return `OK: scanned ${report.filesScanned} file(s), 0 Three.js disposal leaks found.`;
  }

  const lines = report.findings.map(
    (f) =>
      `${f.file}:${f.line}:${f.column}  ${f.severity.toUpperCase()}  ${f.ruleId}  ${f.message}\n  hint: ${f.hint}`
  );
  lines.push(
    `\nScanned ${report.filesScanned} file(s): ${report.errorCount} error(s), ${report.warningCount} warning(s).`
  );
  return lines.join("\n");
}
