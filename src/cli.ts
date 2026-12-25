import { lintFiles } from "./analyzer.js";
import { formatReport, OutputFormat } from "./formatter.js";

function printHelp(): void {
  console.log(`three-dispose-lint - Catch Three.js GPU memory leaks statically

Usage:
  three-dispose-lint [paths...] [options]

Options:
  --format <pretty|json|github|markdown>  Output format (default: pretty)
  --strict                                Treat warnings as errors (exit 1)
  --no-ignore-factories                   Also flag returned factory allocations
  -h, --help                              Show help
`);
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    process.exit(0);
  }

  let format: OutputFormat = "pretty";
  let strict = false;
  let ignoreFactories = true;
  const targets: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--format" && args[i + 1]) {
      format = args[++i] as OutputFormat;
    } else if (a === "--strict") {
      strict = true;
    } else if (a === "--no-ignore-factories") {
      ignoreFactories = false;
    } else {
      targets.push(a);
    }
  }

  const report = lintFiles(targets.length > 0 ? targets : ["."], { strict, ignoreFactories });
  console.log(formatReport(report, format));
  process.exit(report.ok ? 0 : 1);
}

main();
