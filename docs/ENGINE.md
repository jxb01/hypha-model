# Hypha Model · Engine Layer (`app/engine/`)

`app/engine/` 是**可复用的 3D 界面 / 场景运行时层**。3D 界面、场景编辑器、游戏（如 `app/game_demo.html`）是内容层，应该建立在它上面；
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
## v2 补齐：场景绑定 / 序列化 / 音频总线 / UI / LOD

### EntityScene — `engine.entities`

```js
engine.entities.attach(eid, object3d);   // scene.add + 记 eid→object
engine.entities.get(eid); engine.entities.detach(eid); engine.entities.clear();
engine.entities.sync(ecs, { pos: 'Pos', spin: 'Spin' });   // 把 Pos.x/y/z 和 Spin→rotation.y 写到 object
engine.entities.size
```

### 序列化 + Prefabs

```js
engine.useECS(ecs);                       // 绑定 ECS world 给 engine
const snap = engine.serialize();         // { v:1, entities:[{ e, c:{ Pos:{x,y,z}, ... } }] }
const map = engine.restore(snap);        // 重建 → Map<旧eid, 新eid>

engine.prefabs.define('star', {
  components: { Pos: { x: 0, y: 1, z: 0 }, Spin: 0 },
  view: (engine, eid) => myMesh,
});
const e = engine.prefabs.spawn('star', { x: 4, y: 1, z: 2 });   // 组件 + view 都建
```

### AudioBus — `engine.audio`

```js
engine.audio.setMaster(0.8); engine.audio.setGroup('music', 0.5); engine.audio.mute(true);
engine.audio.play(howl, { group: 'sfx', rate: 1.2, volume: 0.8 });
engine.audio.playCount;
```

### UI — `engine.ui`（自带 DOM + 注入样式）

```js
ui.setHud(html); ui.setStat(html); ui.toast('+1', 900); ui.flash();
ui.showOverlay(html); ui.hideOverlay(); ui.q('#bNext'); ui.on('#bNext', fn); ui.overlayEl;
```

### LOD — `engine.assets.lodModel(name, distances)`

```js
const lod = await engine.assets.lodModel('crate');   // THREE.LOD: lod0@0, lod1@6, lod2@12
engine.add(lod);   // camera 靠近/远离会自动切
```

### 迁移：`game_demo.js` 现在是一个纯内容层例子

- 用 `new Engine(...)` 的循环，不再自己 setAnimationLoop
- 用 `engine.input`（bind/down/moveAxes/lock/takeMouse）
- 用 `engine.physics`（addCharacter/addBox/addSphere(sensor)/onContact tags）
- 用 `engine.ECS` + `engine.useECS()`、`engine.entities.attach()` 挂 mesh
- 用 `engine.ui` 的 HUD/overlay/toast/flash/on
- 用 `engine.audio`（AudioBus）+ `engine.assets.synth()`
- 应用自己的逻辑只剩内容：关卡数据、星星/星灵/红心、存档

### 尚在引擎外的

- 自研 WebGPU workbench 的 meshlet GPU culling 还是独立管线（three WebGPURenderer 侧只用到 THREE 内建 frustum culling + LOD）
- workbench 的 bake / UV / CSG pipeline 还没包成 engine API
## v3：bake 管线 + meshlet GPU 剔除进 Engine

### `engine/bake.js` — `<h-model>` → THREE 对象

```js
import { bake, bakeUrl, toGeometry, toMaterial, toMesh, bakeToObject } from './engine/bake.js';

const baked = await bakeUrl('./models/chest.html');   // fetch + bakeModel
const mesh = toMesh(baked, 0);                        // BufferGeometry (pos/nrm/col/uv) + vertexColors 材质
engine.add(mesh);
```

- `bake(src)` = 原来的 `bakeModel(src)`（parse → weld → UV → CSG → LOD → meshlets）
- `toGeometry(lod)` → BufferGeometry；`toMesh(baked, lod)` → THREE.Mesh；`bakeToObject(src)` 一步到位
- `<h-model smooth="40">`、CSG 多颜色、UV 都在 bake 里（实测 pipe 的 2 种颜色仍在）

### `engine/meshlet.js` — GPU-driven meshlet 剔除（TSL）

```js
import { createMeshletMesh } from './engine/meshlet.js';
const mm = createMeshletMesh(baked, 0);
engine.add(mm.mesh);
engine.onUpdate(() => mm.update(engine.camera));   // 更新 6 个视锥平面 uniform
mm.count; mm.countVisible(camera); // 后者只用于统计，不参与剔除
```

做法（three WebGPURenderer + TSL，不用自定义管线）：
- **vertex pulling**：`InstancedBufferGeometry`，instance = meshlet，`vertexIndex` → meshlet 顶点表 storage buffer
  → position / normal / color storage buffers（`storage(StorageInstancedBufferAttribute, ...)`）
- **剔除在 GPU 顶点着色器里**：每个 instance 读自己的 bounding sphere，对 6 个 frustum 平面 uniform 做测试，
  不可见 → `positionNode` 输出 (1e6,1e6,1e6) 被裁掉
- 一个 instanced draw 画完所有 meshlet（chest: 71 meshlets，maxV=192）
- 没有做 workbench 那套 prefix-sum + 压缩 + `drawIndexedIndirect`（three 没暴露 drawIndexedIndirect）
  → 那套留在 workbench 的自研 WebGPU 管线里

`app/meshlet_demo.html` + `meshlet_demo.js`：Engine + bake API + createMeshletMesh + OrbitControls
`node tools/meshlet_test.mjs`：71 meshlets；近距相机 CPU 统计 59 可见；180 fps。