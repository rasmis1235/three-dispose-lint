import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { eslintPlugin, formatReport, lintFiles, lintSource } from "../src/index.js";

test("flags Three.js WebGLRenderTarget and BufferGeometry leaks without .dispose()", () => {
  const code = `
import * as THREE from "three";

export function setupScene(scene: THREE.Scene) {
  const rt = new THREE.WebGLRenderTarget(1024, 1024);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xff0000 });
  scene.add(new THREE.Mesh(geo, mat));
  scene.background = rt.texture;
}
`;
  const findings = lintSource(code, "src/scene.ts");
  assert.ok(findings.some((f) => f.ruleId === "THREE_RENDER_TARGET_LEAK" && f.severity === "error"));
  assert.ok(findings.some((f) => f.ruleId === "THREE_UNTRACKED_DISPOSABLE" && f.resourceType === "BoxGeometry"));
  assert.ok(findings.some((f) => f.ruleId === "THREE_UNTRACKED_DISPOSABLE" && f.resourceType === "MeshStandardMaterial"));
});

test("flags useEffect allocations missing cleanup .dispose() in React Three Fiber", () => {
  const code = `
import { useEffect } from "react";
import { TextureLoader, ShaderMaterial } from "three";

export function EffectMesh() {
  useEffect(() => {
    const tex = new TextureLoader().load("/diffuse.png");
    const mat = new ShaderMaterial();
    console.log(tex, mat);
  }, []);
  return null;
}
`;
  const findings = lintSource(code, "src/EffectMesh.tsx");
  assert.equal(findings.filter((f) => f.ruleId === "R3F_MISSING_EFFECT_CLEANUP").length, 2);
});

test("passes cleanly when useEffect returns .dispose() cleanup or file has teardown", () => {
  const code = `
import { useEffect } from "react";
import * as THREE from "three";

export function CleanMesh() {
  useEffect(() => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial();
    const tex = new THREE.TextureLoader().load("/tex.png");
    return () => {
      geo.dispose();
      mat.dispose();
      tex.dispose();
    };
  }, []);
  return null;
}
`;
  const findings = lintSource(code, "src/CleanMesh.tsx");
  assert.equal(findings.length, 0);
});

test("skips pure factory helpers returning newly allocated geometry and non-Three files", () => {
  const factoryCode = `
import { BoxGeometry } from "three";

export function createCrateGeo() {
  const geo = new BoxGeometry(1, 1, 1);
  return geo;
}
`;
  assert.equal(lintSource(factoryCode, "src/factory.ts").length, 0);
  assert.equal(lintSource("const x = new WebGLRenderTarget();", "src/plain.ts").length, 0);
});

test("ESLint plugin adapter and CLI report leaks cleanly", () => {
  const reported: string[] = [];
  const visitor = eslintPlugin.rules["no-leaked-disposables"].create({
    filename: "bad.ts",
    sourceCode: {
      text: `import * as THREE from "three";\nconst composer = new THREE.EffectComposer(renderer);\n`,
    },
    report: (d) => reported.push(d.message),
  });
  visitor["Program:exit"]();
  assert.equal(reported.length, 1);
  assert.match(reported[0], /THREE_RENDER_TARGET_LEAK/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "three-dispose-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "scene.ts"),
      `import { BufferGeometry } from "three";\nconst g = new BufferGeometry();\n`,
      "utf8"
    );
    const rep = lintFiles([tmp], { strict: true });
    assert.equal(rep.ok, false);
    assert.match(formatReport(rep, "github"), /::error file=/);

    const cli = path.join(process.cwd(), "dist", "esm", "cli.js");
    const run = spawnSync(process.execPath, [cli, tmp, "--strict", "--format", "json"], { encoding: "utf8" });
    assert.equal(run.status, 1);
    const json = JSON.parse(run.stdout);
    assert.equal(json.errorCount, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
