# Hypha Model · Engine Layer (`app/engine/`)

`app/engine/` 是**可复用的运行时层**。游戏（如 `app/game_demo.html`）是内容层，应该建立在它上面；
演示页面只是各个能力的 sample。

```js
import { Engine, ECS } from './engine/index.js';

const engine = await new Engine({ container: 'app' }).init();
engine.physics.addGround({ y: 0, hx: 40, hz: 40 });

const char = engine.physics.addCharacter({ x: 0, y: 0.8, z: 0 });
engine.input.bind('forward', 'KeyW').bind('back', 'KeyS').bind('left', 'KeyA').bind('right', 'KeyD').bind('jump', 'Space');

engine.onFixed((dt) => {                      // 1/60 s fixed step
  const a = engine.input.moveAxes();
  char.move(a.x * 4.4 * dt, -9.8 * dt * dt, -a.y * 4.4 * dt);
});
engine.onUpdate((dt) => { /* camera, visuals */ });
engine.start();
```

## 模块

| 文件 | 导出 | 内容 |
|---|---|---|
| `engine.js` | `Engine` | WebGPURenderer + scene + camera + 灯光、固定步长循环、`onFixed` / `onUpdate` / `onResize`、fps / frame / time、input / assets / physics 实例 |
| `input.js` | `Input` | 键盘 keys、named actions (`bind/down/pressed`)、`moveAxes()`、pointer-lock 鼠标 delta (`takeMouse`)、`lock()/unlock()` |
| `physics.js` | `Physics`, `Character` | Rapier 封装：`addGround` / `addBox` / `addSphere` / `addCharacter` / `raycast` / `tag` / `onContact`；`Character.move(dx,dy,dz)` 走 kinematic character controller |
| `assets.js` | `Assets`, `makeWav` | `model('crate')` → 缓存 GLTFLoader（`./exports/<name>.lod0.glb`）；`synth(key, seconds, fn, opts)` → 页内合成 WAV 的 Howl（无网络请求） |
| `ecs.js` | `ECS` + bitECS re-exports | `new ECS({Pos, Spin, ...})` → `spawn / add / remove / destroy / query / has / tick`；底层 `world` 照旧可访问 |
| `index.js` | 上面全部 | 唯一入口 |

## Engine

```ts
new Engine({ container, background = 0x070b12, gravity = {x:0,y:-24,z:0}, fov = 55 })
await engine.init()          // 建 renderer/scene/camera/light、input、assets、physics
engine.add(obj3d)            // scene.add 的简写
engine.onFixed(fn(dt))       // 在 physics.step 之前跑（固定 1/60）
engine.onUpdate(fn(dt))      // 每渲染帧
engine.start() / stop()
engine.fps, engine.frame, engine.time { dt, elapsed }
engine.renderer / scene / camera / input / physics / assets
```

循环：`_acc += dt` → while ≥ timestep：跑 onFixed → physics.step → 然后 onUpdate → render → input.endFrame。
最多 5 个 fixed step / 帧，超出丢弃 accum。

## Input

```js
engine.input.bind('forward', 'KeyW').bind('jump', 'Space', 'KeyJ');
engine.input.down('forward');   // held
engine.input.pressed('jump');   // 这一帧刚按下
engine.input.moveAxes();        // {x: D−A, y: W−S} 用绑定名
engine.input.lock(); engine.input.takeMouse(); // 鼠标锁定 + 累计 delta（读后清零）
// 也能直接读 engine.input.keys['KeyW']
```

## Physics

```js
engine.physics.addGround({ y: 0, hx: 40, hz: 40 });
engine.physics.addBox({ x, y, z, hx, hy, hz, fixed: true, sensor: false, tag });
engine.physics.addSphere({ x, y, z, radius, fixed, sensor, tag });
const ch = engine.physics.addCharacter({ x, y, z, radius: 0.3, halfHeight: 0.5 });
ch.move(dx, dy, dz); ch.grounded; ch.pos; ch.teleport(x, y, z);
engine.physics.raycast(origin, dir, 100) → { toi, collider, tag } | null
engine.physics.onContact = (a, b, started) => { /* tags */ };
```

## Assets / ECS

```js
const gltf = await engine.assets.model('crate');   // → exports/crate.lod0.glb, 缓存
const sfx = engine.assets.synth('blip', 0.12, (t) => Math.sin(2*Math.PI*(440+440*t/0.12)*t)*Math.exp(-t*30)*0.5);

const ecs = new ECS({ Pos: { x: new Float32Array(MAX), ... }, Spin: new Float32Array(MAX), Orb: { value: new Float32Array(MAX) } });
const e = ecs.spawn('Pos', 'Spin', 'Orb');
for (const e of ecs.query('Spin')) ecs.components.Spin[e] += dt;
ecs.tick(dt);
```

## 现在的边界（引擎还没有的）

- entity ↔ Object3D 的场景图绑定（现在是手写 map / 手工同步，`engine_demo.js` 里就有）
- 材质 / LOD / meshlet culling 还没接进 Engine（它们在 workbench、three_demo 独立示例里）
- 音频总线 / 音量 / 池 还在 assets.synth 的 Howl 层
- 序列化（场景 JSON）、关卡/预制体、UI、存档 → 还没有 engine 级 API
- 阴影 / 后处理 / 雾 等渲染特性

## 示例

- `app/engine_demo.html` — 只用 Engine：`addGround`、`addBox`（40 个动态刚体）、`addCharacter`、
  `input` 绑定、`onFixed`、`onUpdate`、ECS 旋转的水晶
- `app/game_demo.html` — 内容层例子（关卡、星灵、红心、菜单、存档）
- 其它 sample 页（workbench / three_demo / physics_demo / ecs_demo / audio_demo / editor / batched_demo）
  仍在展示单独能力，之后可以逐个迁到 engine 层