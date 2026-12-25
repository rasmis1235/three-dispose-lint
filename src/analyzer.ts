import fs from "node:fs";
import path from "node:path";
import { DisposeFinding, LintOptions, LintReport } from "./types.js";

const THREE_IMPORT_RE =
  /(?:from\s+["'](?:three(?:\/[^"']*)?|@react-three\/[^"']*)["']|require\(["'](?:three(?:\/[^"']*)?|@react-three\/[^"']*)["']\))/;

const DISPOSE_CALL_RE = /\.\s*dispose\s*\(\s*\)/;
const TRAVERSE_DISPOSE_RE = /\.\s*traverse\s*\([^)]*dispose/s;
const DISPOSE_HELPER_RE = /\bdispose(?:Object|Hierarchy|Resources|Material|Geometry|Mesh|Scene)\s*\(/;

const HEAVY_RENDER_TARGETS = [
  "WebGLRenderTarget",
  "WebGLMultipleRenderTargets",
  "WebGLCubeRenderTarget",
  "WebGL3DRenderTarget",
  "EffectComposer",
  "PMREMGenerator",
];

const THREE_DISPOSABLES = [
  ...HEAVY_RENDER_TARGETS,
  "BufferGeometry",
  "InstancedBufferGeometry",
  "BoxGeometry",
  "SphereGeometry",
  "PlaneGeometry",
  "CylinderGeometry",
  "ConeGeometry",
  "TorusGeometry",
  "TorusKnotGeometry",
  "CircleGeometry",
  "RingGeometry",
  "ExtrudeGeometry",
  "ShapeGeometry",
  "TubeGeometry",
  "LatheGeometry",
  "EdgesGeometry",
  "WireframeGeometry",
  "Material",
  "MeshBasicMaterial",
  "MeshStandardMaterial",
  "MeshPhysicalMaterial",
  "MeshLambertMaterial",
  "MeshPhongMaterial",
  "MeshToonMaterial",
  "MeshNormalMaterial",
  "MeshDepthMaterial",
  "ShaderMaterial",
  "RawShaderMaterial",
  "PointsMaterial",
  "LineBasicMaterial",
  "LineDashedMaterial",
  "SpriteMaterial",
  "ShadowMaterial",
  "Texture",
  "DataTexture",
  "Data3DTexture",
  "CanvasTexture",
  "CubeTexture",
  "VideoTexture",
  "CompressedTexture",
];

const LOADER_CLASSES = [
  "TextureLoader",
  "CubeTextureLoader",
  "DataTextureLoader",
  "RGBELoader",
  "EXRLoader",
  "KTX2Loader",
];

const NEW_DISPOSABLE_RE = new RegExp(
  `\\bnew\\s+(?:THREE\\s*\\.\\s*)?(${THREE_DISPOSABLES.join("|")})\\s*\\(`,
  "g"
);

const LOADER_LOAD_RE = new RegExp(
  `\\bnew\\s+(?:THREE\\s*\\.\\s*)?(${LOADER_CLASSES.join("|")})\\s*\\([^)]*\\)\\s*\\.\\s*load(?:Async)?\\s*\\(`,
  "g"
);

const NAMED_LOADER_VAR_RE = new RegExp(
  `(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*new\\s+(?:THREE\\s*\\.\\s*)?(${LOADER_CLASSES.join("|")})\\s*\\(`,
  "g"
);

const REACT_EFFECT_RE = /\buse(?:Layout)?Effect\s*\(/g;

function stripCommentsAndStrings(code: string): string {
  // Replace comments with spaces while keeping line breaks so line numbers remain accurate
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
}

function lineAndCol(text: string, index: number): { line: number; column: number } {
  const before = text.slice(0, index);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

function findEnclosingEffectSpans(code: string): Array<{ start: number; end: number; hasDispose: boolean }> {
  const spans: Array<{ start: number; end: number; hasDispose: boolean }> = [];
  REACT_EFFECT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = REACT_EFFECT_RE.exec(code)) !== null) {
    let depth = 0;
    let started = false;
    let end = code.length;
    for (let i = m.index; i < code.length; i++) {
      const ch = code[i];
      if (ch === "(") {
        depth++;
        started = true;
      } else if (ch === ")") {
        depth--;
        if (started && depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    const snippet = code.slice(m.index, end);
    const hasReturnCleanup =
      /return\s*\(\s*\)\s*=>|return\s+function/.test(snippet) &&
      (DISPOSE_CALL_RE.test(snippet) || DISPOSE_HELPER_RE.test(snippet) || TRAVERSE_DISPOSE_RE.test(snippet));
    spans.push({ start: m.index, end, hasDispose: hasReturnCleanup });
  }
  return spans;
}

function looksLikeReturnedFactory(code: string, matchIndex: number): boolean {
  const lineStart = code.lastIndexOf("\n", matchIndex) + 1;
  const linePrefix = code.slice(lineStart, matchIndex);
  if (/\breturn\s+$/.test(linePrefix)) return true;

  // Check if assigned to variable and returned before file ends in a small pure helper
  const assignMatch = linePrefix.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*$/);
  if (!assignMatch) return false;
  const varName = assignMatch[1];
  const rest = code.slice(matchIndex, Math.min(code.length, matchIndex + 1200));
  return new RegExp(`\\breturn\\s+${varName}\\b`).test(rest);
}

export function lintSource(source: string, file = "input.ts", options: LintOptions = {}): DisposeFinding[] {
  if (!THREE_IMPORT_RE.test(source)) {
    return [];
  }

  const clean = stripCommentsAndStrings(source);
  const findings: DisposeFinding[] = [];
  const fileHasDispose =
    DISPOSE_CALL_RE.test(clean) || TRAVERSE_DISPOSE_RE.test(clean) || DISPOSE_HELPER_RE.test(clean);
  const effectSpans = findEnclosingEffectSpans(clean);
  const ignoreFactories = options.ignoreFactories !== false;

  // 1. Check inline loader.load(...) calls
  const loaderHits: Array<{ index: number; type: string }> = [];
  LOADER_LOAD_RE.lastIndex = 0;
  let lm: RegExpExecArray | null;
  while ((lm = LOADER_LOAD_RE.exec(clean)) !== null) {
    loaderHits.push({ index: lm.index, type: lm[1] });
  }

  // Also check `const loader = new TextureLoader(); ... loader.load(...)`
  NAMED_LOADER_VAR_RE.lastIndex = 0;
  let vm: RegExpExecArray | null;
  while ((vm = NAMED_LOADER_VAR_RE.exec(clean)) !== null) {
    const varName = vm[1];
    const loaderType = vm[2];
    const callRe = new RegExp(`\\b${varName}\\s*\\.\\s*load(?:Async)?\\s*\\(`, "g");
    let cm: RegExpExecArray | null;
    while ((cm = callRe.exec(clean)) !== null) {
      loaderHits.push({ index: cm.index, type: loaderType });
    }
  }

  for (const hit of loaderHits) {
    const { line, column } = lineAndCol(clean, hit.index);
    const insideEffect = effectSpans.find((s) => hit.index >= s.start && hit.index <= s.end);
    if (insideEffect && !insideEffect.hasDispose) {
      findings.push({
        file,
        line,
        column,
        ruleId: "R3F_MISSING_EFFECT_CLEANUP",
        severity: "error",
        resourceType: hit.type,
        message: `${hit.type}.load() inside useEffect has no cleanup calling .dispose().`,
        hint: "Return () => texture.dispose() from useEffect cleanup.",
      });
    } else if (!fileHasDispose) {
      findings.push({
        file,
        line,
        column,
        ruleId: "THREE_TEXTURE_LOADER_NO_DISPOSE",
        severity: options.strict ? "error" : "warning",
        resourceType: hit.type,
        message: `${hit.type}.load() loads GPU textures, but no .dispose() call exists in this file.`,
        hint: "Dispose loaded textures on unmount or scene teardown.",
      });
    }
  }

  // 2. Check `new THREE.<Disposable>(...)` / `new <Disposable>(...)`
  NEW_DISPOSABLE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NEW_DISPOSABLE_RE.exec(clean)) !== null) {
    const resourceType = m[1];
    const pos = lineAndCol(clean, m.index);
    const insideEffect = effectSpans.find((s) => m!.index >= s.start && m!.index <= s.end);

    if (insideEffect) {
      if (!insideEffect.hasDispose) {
        findings.push({
          file,
          line: pos.line,
          column: pos.column,
          ruleId: "R3F_MISSING_EFFECT_CLEANUP",
          severity: "error",
          resourceType,
          message: `new ${resourceType}() allocated inside useEffect without a .dispose() cleanup return.`,
          hint: `Store reference and call .dispose() in the useEffect cleanup callback.`,
        });
      }
      continue;
    }

    if (fileHasDispose) continue;
    if (ignoreFactories && looksLikeReturnedFactory(clean, m.index)) continue;

    const isHeavyTarget = HEAVY_RENDER_TARGETS.includes(resourceType);
    findings.push({
      file,
      line: pos.line,
      column: pos.column,
      ruleId: isHeavyTarget ? "THREE_RENDER_TARGET_LEAK" : "THREE_UNTRACKED_DISPOSABLE",
      severity: isHeavyTarget || options.strict ? "error" : "warning",
      resourceType,
      message: isHeavyTarget
        ? `new ${resourceType}() allocates offscreen GPU framebuffers with no .dispose() in this file.`
        : `new ${resourceType}() allocates GPU memory with no .dispose() call in this file.`,
      hint: `Call ${resourceType.charAt(0).toLowerCase() + resourceType.slice(1)}.dispose() when tearing down.`,
    });
  }

  return findings;
}

const SOURCE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs"]);
const DEFAULT_IGNORE = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage"]);

function collectFiles(targetPath: string, ignore: Set<string>, out: string[]): void {
  if (!fs.existsSync(targetPath)) return;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    if (SOURCE_EXTS.has(path.extname(targetPath))) out.push(targetPath);
    return;
  }
  if (!stat.isDirectory()) return;
  for (const entry of fs.readdirSync(targetPath)) {
    if (ignore.has(entry)) continue;
    collectFiles(path.join(targetPath, entry), ignore, out);
  }
}

export function lintFiles(paths: string[], options: LintOptions = {}): LintReport {
  const ignoreSet = new Set([...DEFAULT_IGNORE, ...(options.ignore || [])]);
  const files: string[] = [];
  for (const p of paths) {
    collectFiles(path.resolve(p), ignoreSet, files);
  }

  const findings: DisposeFinding[] = [];
  for (const abs of files) {
    const rel = path.relative(process.cwd(), abs).replace(/\\/g, "/");
    const content = fs.readFileSync(abs, "utf8");
    findings.push(...lintSource(content, rel, options));
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;

  return {
    filesScanned: files.length,
    errorCount,
    warningCount,
    ok: errorCount === 0,
    findings,
  };
}

export function lintDirectory(dir = ".", options: LintOptions = {}): LintReport {
  return lintFiles([dir], options);
}
