# three-dispose-lint

Catch Three.js GPU memory leaks before production: statically detects `BufferGeometry`, `Material`, `Texture`, `TextureLoader`, and `WebGLRenderTarget` allocations missing `.dispose()` cleanup. Zero runtime dependencies.

## Quick Start

```bash
npx three-dispose-lint src/
npx three-dispose-lint src/ --strict --format github
```

## Rules

| Rule ID | Default Severity | What It Catches |
|---|---|---|
| `THREE_RENDER_TARGET_LEAK` | `error` | `WebGLRenderTarget` / `EffectComposer` / `PMREMGenerator` without `.dispose()` |
| `R3F_MISSING_EFFECT_CLEANUP` | `error` | Three.js resources created inside React `useEffect` / `useLayoutEffect` without a cleanup return calling `.dispose()` |
| `THREE_TEXTURE_LOADER_NO_DISPOSE` | `warning` | `TextureLoader` / `RGBELoader` / `KTX2Loader` `.load()` calls with no `.dispose()` teardown |
| `THREE_UNTRACKED_DISPOSABLE` | `warning` | `BufferGeometry`, `Material`, or `Texture` instances with no `.dispose()` call in the file |

## ESLint Integration (Flat Config)

```js
import { eslintPlugin } from "three-dispose-lint";

export default [
  {
    plugins: { "three-dispose": eslintPlugin },
    rules: { "three-dispose/no-leaked-disposables": "warn" },
  },
];
```

## Why `three-dispose-lint`?

Pairs naturally with [`gltf-budget`](https://github.com/rasmis1235/gltf-budget): `gltf-budget` prevents oversized `.glb`/`.gltf` assets from shipping, and `three-dispose-lint` catches runtime WebGL/VRAM leaks in application code.
