export type LintSeverity = "error" | "warning";

export type DisposeRuleId =
  | "THREE_RENDER_TARGET_LEAK"
  | "R3F_MISSING_EFFECT_CLEANUP"
  | "THREE_TEXTURE_LOADER_NO_DISPOSE"
  | "THREE_UNTRACKED_DISPOSABLE";

export interface DisposeFinding {
  file: string;
  line: number;
  column: number;
  ruleId: DisposeRuleId;
  severity: LintSeverity;
  resourceType: string;
  message: string;
  hint: string;
}

export interface LintOptions {
  strict?: boolean;
  ignoreFactories?: boolean;
  ignore?: string[];
}

export interface LintReport {
  filesScanned: number;
  errorCount: number;
  warningCount: number;
  ok: boolean;
  findings: DisposeFinding[];
}
