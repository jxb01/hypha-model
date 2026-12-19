# Hypha Model

**给 AI 的 3D 界面层** —— 写 HTML，得到可交互的 3D 界面。

一个 `<h-model>` 文档描述几何，`app/engine/` 出渲染、物理、ECS、输入、音频和 UI。3D 仪表盘、空间 HUD、
产品展示、带手柄的查看器、交互场景、游戏原型——同一套文本标记；不用 Blender，不用导出 FBX。

![workbench](docs/workbench.png)

## 它适合做什么

- **3D 界面 / 空间化 UI** — 3D 仪表盘和 HUD、带 TransformControls 手柄的查看器、参数化产品展示、可交互数据可视化
  （`engine.ui` 的 HUD / overlay / toast + three 的 TSL 节点材质）
- **3D 模型** — `<h-model>` 几何 → bake（焊接 / UV / CSG 多色 / LOD / 硬边平滑）→ 显示
- **交互场景** — ECS + Rapier 物理 + 骨骼动画 + 音频 + 鼠标键盘输入
- **游戏原型** — 完整例子 `app/game_demo.html`（3 关 · 星灵 · 红心 · 存档）

> 一句话：**Hypha Model = 文本优先的 3D 界面层** —— AI 写 HTML → bake → WebGPU 3D 界面。
> 好写、可 diff、可复现；能做界面，也能做模型和游戏。

## 为什么

- **模型是文本**：AI 会写 HTML，人能 diff，git 能版本化；不需要 Blender、不需要导出 FBX。
- **参数化**：改一行属性就是新变体；一个程序生成一百个变体。
- **自动优化**：烘焙时做焊接、LOD、AABB，并输出一份可以喂给 AI 的报告。
- **可复现**：同样的源码 + 同样的版本 → 同样的网格。

## 快速开始

```bash
node start.mjs        # → http://127.0.0.1:8140/index.html   （Windows 也可以双击 start.cmd）
```

或者在 Tauri 2 里跑同样的页面：

```bash
npm install
npm run dev
```

需要 WebGPU：Chrome / Edge 113+，或 Safari 26+。

## 模型格式

```html
<h-model name="crate">
  <h-box size="1 0.8 1" color="#a8783f"></h-box>
  <h-box size="1.08 0.08 1.08" y="0.42" color="#8a5f2e"></h-box>
  <h-instances count="4 1 1" step="0.45 0 0">
    <h-box size="0.12 0.8 0.12" color="#7a5a35"></h-box>
  </h-instances>
</h-model>
```

| 标签 | 属性 |
|---|---|
| `h-box` | `size="w h d"` |
| `h-sphere` | `radius` |
| `h-cylinder` | `radius`, `height` |
| `h-cone` | `radius`, `height` |
| `h-torus` | `radius`, `tube`（HTML 属性名不分大小写，所以不用 R/r）|
| `h-extrude` | `points="x z x z …"`（多边形轮廓，XZ 平面）, `depth`（沿 Y 挤出）|
| `h-revolve` | `profile="r y r y …"`（母线，绕 Y 轴旋转）, `seg`（分段数）|
| `h-instances` | `count="nx ny nz"`, `step="x y z"` |

任何元素都可以带：`x y z`（平移）、`rx ry rz`（角度）、`sx sy sz` / `scale`、`color="#rrggbb"`。
嵌套元素继承变换。示例模型在 `app/models/`：crate、tree、sword、fence、vase（revolve）、star（extrude）。

`h-extrude` 用耳切法三角化任意简单多边形（自动定向）；`h-revolve` 按母线法线算平滑着色。

## bake → optimize

`app/models_bake.js`，零依赖：

1. **几何**：标签 → 三角网格（每个图元逐顶点变换，法线用 cofactor 矩阵）
2. **焊接**：相同 pos/normal/color 的顶点合并，网格索引化
3. **LOD1 / LOD2**：顶点聚类简化，目标为三角形数的 55% / 22%（自动挑选不坍塌的格子大小）
4. **AABB** + 优化报告（三角形数、顶点数、字节数、LOD、耗时）

实测（headless Edge / RTX 5060）：

```
crate   source 120 tris → 240 verts, 9.8 KB · LOD 120 → 76 → 60 · bake 10.8 ms
tree    LOD 3152 → 2000 → 556
sword   LOD 912 → 148 → 148
fence   LOD 72 → 56 → 8
vase    revolve 448 tris · LOD 448 → 304 → 104
star    extrude  36 tris · LOD 36 → 16 → 16
```

## 页面怎么用

- 左边：模型源码 · **烘焙** → 右边 WebGPU 渲染（自动旋转）
- **LOD 0/1/2** 按钮切换索引缓冲
- **保存为模型**：写进 `localStorage`（`hypha.models.v1`），下拉框可重新载入
- 示例下拉框：crate / tree / sword / fence
- headless 冒烟测试：`node tools/model_probe.mjs`（Edge CDP，打印报告 + 截图）

## 目录

```
app/index.html        模型烘焙台页面
app/models_ui.js      WebGPU 渲染 + UI
app/models_bake.js    HTML 解析 · 几何生成 · 优化器（零依赖）
app/models/*.html     示例模型
tools/serve.mjs       零依赖静态服务器
tools/model_probe.mjs headless Edge 探针
src-tauri/            Tauri 2 壳（frontendDist = ../app，host_info 命令）
```

## 还没做

布尔运算、挤出/旋转体、UV、贴图、平滑组；LOD 用的是顶点聚类（细长部件会明显变形）；
没有实例去重、没有二进制保存格式（源码就是资产）。

## 相关

GPU 运行时：[hypha](https://github.com/jxb01/hypha)（字节码解释器 / 热更新内核 / WebGPU 演示）。
本仓库只放「模型」这一层。
---

## Agent 层：skill + tools + space

这一层不是「把模型管死」的编排代码，而是给它三样东西，让它自己干活：

- **skill** — [`skills/hypha-model/SKILL.md`](skills/hypha-model/SKILL.md)：格式表、工具、循环、例子。按需加载，
  不是硬编码的 system prompt。
- **space** — `models/`（agent 写的源码）和 `shots/`（引擎渲染的截图）。文件系统就是它的工作台。
- **tools** — `node tools/bake.mjs models/<name>.html` 打印报告并写 `shots/<name>.png`；
  `node tools/mcp.mjs` 是 MCP stdio server，同一个 bake 还会直接返回 **image content block**（960×540 的 canvas 截图）。

```
bake_model(path)  ->  text: JSON report
                  ->  image: the rendered screenshot   ← the model sees the picture itself
view_model(path)  ->  image
list_models()     ->  models/*.html
```

配置：仓库根的 `.mcp.json` 已指到这个 server；把 `skills/hypha-model/` 放进 agent 的 skills 目录即可。
没有图像工具条的 harness，也可以直接 `node tools/bake.mjs` + 打开 `shots/*.png`。

### 为什么不是「生成 → 文本点评 → 改」的循环

2026 年的几篇 agent 论文指向同一个方向：

- **How Much of a Harness Does a Strong Agent Need for Autonomous ML Engineering?** (arXiv 2609.40303)：
  同等时间/同一前沿模型下，最小 harness（read / write / bash + 文件系统）与复杂多代理编排持平；
  收益几乎全部来自 backbone 和可执行环境，不是外层编排。
- **Agent Skills for LLMs** (arXiv 2602.12430)、**Agentic Context Engineering** (ICLR 2026)：
  把说明按需加载成 skill，比塞进固定 prompt 更省 context、也更能复用。
- **Screenshots or Tools?** (arXiv 2608.03327)：有工具不等于会用；能力强的模型自己能决定何时调用工具。

所以：**不写死「生成→点评→改」的流水线，也不让模型用文字转述它看到的图** ——
工具返回值里直接带 image block，模型看原图，自己决定下一步。

（`tools/gen_model.mjs` 那个带固定格式 system prompt 的旧脚本已删掉，因为它正是上面说的反例。）
## 外部 agent 接入

这个仓库本身就是一个给外部 coding agent 的「工具 + skill + 空间」：

| host | 怎么接 |
|---|---|
| **Claude Code** | 仓库根的 `.mcp.json` 会被识别（批准 hypha-model server）；skill 复制一下：`cp -r skills/hypha-model .claude/skills/` |
| **Codex CLI** | `~/.codex/config.toml` 加 `[mcp_servers.hypha-model]` `command = "node"` `args = ["<abs>/tools/mcp.mjs"]`；仓库根的 `AGENTS.md` 自动读 |
| **Cursor** | `.cursor/mcp.json` 已放好 |
| **其他 MCP host** | 直接跑 `node tools/mcp.mjs`，工具 `bake_model` / `view_model` / `list_models` |

`.mcp.json` 里用的是相对仓库：`node tools/mcp.mjs` —— 所以 host 要在本目录启动，
或者把 `tools/mcp.mjs` 换成绝对路径。
---

## 开源依赖（能用就不手搓）

| 部件 | 库 | 许可证 | 状态 |
|---|---|---|---|
| 多边形三角化（extrude 顶底盖） | **earcut 3.2.5** | ISC | ✅ 已接入 `app/vendor/earcut.js`（替换手搓耳切） |
| 网格简化 / LOD | **meshoptimizer** MeshoptSimplifier 1.3.0 | MIT | ✅ 已接入 `app/vendor/meshopt_simplifier.js`（手搓的 vertex clustering 只作回退） |
| 顶点/索引压缩 | meshoptimizer MeshoptEncoder + Decoder | MIT | ✅ 已接入 — report.compressed |
| BVH / 射线拾取 | three-mesh-bvh 0.10.1 | MIT | ✅ 已接入 — `tools/bvh.mjs` |
| 布尔 / CSG | manifold-3d 4.0.0 | Apache-2.0 | ✅ 已接入 — `<h-subtract>` / `<h-union>` / `<h-intersect>` |
| glTF 导出 | @gltf-transform/core 4.5.1 | MIT | ✅ 已接入 — `tools/export_gltf.mjs` |
| meshlet / 视锥 | meshoptimizer MeshoptClusterizer | MIT | ✅ 已接入 — report.meshlets |

### 换掉之后（同一台机、headless Edge）

| 模型 | LOD1 之前 → 之后 | LOD2 之前 → 之后 | bake ms 之前 → 之后 |
|---|---|---|---|
| tree | 2000 → **1733** | 556 → **693** | 63.1 → **13.7** |
| sword | 148 → **501** | 148 → **200** | 4.7 → 4.1 |
| vase | 304 → **224** | 104 → **98** | 11.3 → **2.0** |
| chest | 1248 → **2335** | 1026 → **933** | 20.3 → **15.3** |
| crate / star / fence | 不变（见下） | 不变 | ~2–6 ms |

**为什么数字变大了还更好**：以前的顶点聚类会「过冲」——chest 目标是 55%，它直接砍到 29%（1248），
细长件直接烂掉（sword 912→148）。meshoptimizer 的二次误差简化精确停在目标（chest 2335 = 55%），
所以同样目标下**质量好得多、三角形更多**。对全平面拼接的盒子类网格（crate/star/fence）
它有接缝简化不动，然后回退到手搓聚类（数字不变）。
### 这些接入的实测结果

- **压缩**：chest 147,492 B → **44,632 B**（3.3×），LOD1/LOD2 同压缩；crate 10,080 → 1,662 B（6×）。
  `report.compressed` 是每个 LOD 的 `encodeVertexBuffer` + `encodeIndexBuffer` 后字节数。
- **meshlet**：chest 4248 tris → **70 个 meshlet**（max 64 verts / 64 tris），report.meshlets。
- **CSG**：`app/models/pipe.html` ＝ 外圆柱 − 内圆柱 → 空心管（manifold-3d，160 tris，bake 14 ms）。
  写法：`<h-subtract color="…"><h-cylinder …/><h-cylinder …/></h-subtract>`（第一个孩子是基体，其余是操作数；
  子元素变换照常生效；结果用容器的 color，法线按面积加权重算）。union / intersect 同理。
- **BVH**：chest 4248 tris → build **8.4 ms**，一条射线打中 6 次（first distance 11.3128, faceIndex 2088）。
  `node tools/bvh.mjs app/models/chest.html`
- **glTF**：`node tools/export_gltf.mjs app/models/chest.html` → `exports/chest.glb`（148 KB，POSITION/NORMAL/COLOR_0 + indices）。
---

## 运行时优化（这轮接上的）

| 项 | 做法 | 实测 |
|---|---|---|
| **自动 LOD** | 包围球在屏幕上的覆盖率 `rad / (dist·tan(fov/2))`：>0.5 → LOD0，>0.18 → LOD1，否则 LOD2 | chest：zoom 1 → LOD0(4248)，zoom 4 → LOD1(2335)，zoom 8 → LOD2(933) |
| **meshlet + 视锥剔除** | meshoptimizer clusterizer 的 bounds（center+radius）逐帧对 6 个视锥平面做球测试，只画可见 meshlet（每个一个 drawIndexed） | chest 70 个 meshlet；zoom 0.2 时可见 41/70 |
| **压缩上传路径** | bake 产出 `MeshoptEncoder` 的 vertex/index 编码块 → `MeshoptDecoder.decodeVertexBuffer/IndexBuffer` → 直接写 GPU buffer（与渲染布局一致：36 B/vert 的 pos/normal/color） | decode 0.1–0.9 ms；chest LOD0 147 KB → 44.6 KB 存储 |

UI 里多了：`自动 LOD` 勾选框、相机距离滑条（0.6–8×）、`meshlet 剔除` 勾选框。
点 LOD 按钮会取消自动。`window.__modelState()` 可以读 `{lodIndex, autoLod, cullOn, zoom, visibleMeshlets, idxCount, decodeMs}`。
`node tools/ui_test.mjs` 是这部分的 CDP 回归（自动 LOD 三档、culling 41/70）。
---

## three.js WebGPURenderer 演示（`three_demo.html`）

`app/three_demo.html` + `app/three_demo.js`：**不用我们自己的渲染器**，把 GLB 喂给 three.js（r187）的
`WebGPURenderer`。import map 指向 `app/vendor/three/`（three.core.js / three.tsl.js / three.webgpu.js + GLTFLoader / OrbitControls）。

- `tools/export_gltf.mjs` 现在每个模型写 3 个 GLB：`exports/<name>.lod0.glb` / `.lod1.glb` / `.lod2.glb`（`.glb` = lod0）
- 页面用 `GLTFLoader` 加载三级，组成 `THREE.LOD`（距离 0 / 6 / 12），`OrbitControls` 环绕
- 实测（headless Edge，RTX 5060）：`backend: WebGPU`, 180 fps, chest 默认视角 lod 1
- `node tools/three_test.mjs` → CDP 验证：ready，state `{backend:'WebGPU', fps, lod}`，换模型后重新加载
- 服务端 `serve.mjs` 加了 `/exports/` 路由（静态根仍是 app/）

这证明：hypha-model 的产物（GLB + LOD 链）是 three.js 直接吃的标准数据 — 渲染层可以整个交给 three。
---

## UV（本轮）

烘焙时给所有图元生成 UV（`uv` Float32Array，2 个 float/顶点）：

- box：每面 0–1；sphere：经纬（u=lon/2π, v=lat/π）；cylinder/cone：侧面 u=角度, v=高度，端盖平坦投影；
- torus：双参数；extrude：端盖 = XZ 包围盒投影，侧壁 = 周长/高度；revolve：u=角度, v=母线；
- **CSG 结果**：按法线主导轴的 triplanar 投影 + 包围盒归一化。

`weld` 的 key 现在包含 uv → 接缝（经纬 0/2π 等）不再被焊在一起（chest 顶点 2681 → 2779）。
顶点布局 36 B → **44 B**（pos·nrm·col·uv），meshopt 编码/decode 同步 44 B；
工作台 shader 读了 `uv`：片元里 8×8 checker → 截图里宝箱表面就是棋盘格（证明 UV 是真的）；
GLB 导出加了 **TEXCOORD_0**；three demo 里给材质贴了一张 CanvasTexture 棋盘（repeat 4×4）。

⚠️ xatlasjs 0.2.0 的 web bundle 加载后 `window.XAtlas == {}`（Api 没导出，实际不可用），
所以我没接 xatlas，用了逐图元解析 UV（无需 wasm，bake 没变慢）。以后想用 xatlas 得自己 build 或修 export。
---

## 骨骼动画（本轮）

AI 用 HTML 写：

```html
<h-rig>
  <h-bone name="root" y="0.8">
    <h-bone name="spine" y="0.25">
      <h-bone name="head" y="0.5"></h-bone>
      <h-bone name="armR" x="0.42" y="0.2"><h-bone name="foreR" y="-0.35"></h-bone></h-bone>
    </h-bone>
  </h-bone>
</h-rig>

<h-anim name="wave" len="1" loop>
  <h-track bone="armR" axis="z" keys="0:0 0.25:-45 0.5:0 0.75:20 1:0"/>
  <h-track bone="head" axis="y" keys="0:0 0.5:20 1:0"/>
</h-anim>
```

- `<h-bone>` 嵌套，属性同几何（x y z / rx ry rz）→ 静止姿态的世界矩阵、inverseBindMatrices
- **权重自动算**：每个顶点到每根骨骼线段（bone→子骨骼平均位置）的距离，取最近 4 个，权重 1/(d+0.02)³ 归一化 → `JOINTS_0` / `WEIGHTS_0`
- `<h-anim name len loop>` + `<h-track bone axis keys="t:deg …">`：单轴欧拉关键帧，线性插值 → 四元数（Ry·Rx·Rz，与 localMatrix 一致）
- glTF 导出：`skin`（joints + inverseBindMatrices）+ 每根被动画骨骼一条 `rotation` 通道（LINEAR sampler）
- three demo：GLTFLoader 得到 SkinnedMesh + `gltf.animations` → `AnimationMixer`，循环里 `mixer.update(dt)`；骨骼模型只用 LOD0
- 自研 WebGPU 工作台**没有蒙皮** → 显示静止姿态（动画只在 three 那条路播放）
- 样例 `app/models/wave.html`（6 骨、84 tris、`wave` 动画）；`node tools/anim_test.mjs` 验证：`skinned:true, anim:'wave', time 0.636→1.352, 181 fps`
---

## 物理（Rapier，本轮）

`app/physics_demo.html` + `app/physics_demo.js` — Rapier 0.21 (WASM) 的落箱基准。

- **默认用 SIMD build**（`@dimforge/rapier3d-simd-compat`）；`?simd=0` 切标量版
- 固定步长 1/60 累加器：`while (acc >= h) world.step()` → 60 steps/s
- 地面：fixed body + `ColliderDesc.cuboid(40, 0.5, 40)`；N 个 box：`RigidBodyDesc.dynamic` + `cuboid(0.25)`，density 1 / friction .6 / restitution .05
- **渲染只有一个 InstancedMesh**（500–4000 个 box，1 draw call）；每帧从 `body.translation()/rotation()` 填 `instanceMatrix`
- `window.__physicsState()` → `{count, stepMs, fps, stepsPerSec, awake}`；`window.__physicsSetCount(n)` 重建
- `node tools/physics_test.mjs [?simd=1]`：headless Edge CDP 基准，`stepMs` 只包 `world.step()`

| boxes | 标量 step | **SIMD step** | SIMD fps |
|---:|---:|---:|---:|
| 500 | 1.99 ms | **1.14 ms** | 180 |
| 1000 | 3.34 ms | **2.22 ms** | 180 |
| 2000 | 6.46 ms | **4.03 ms** | 180 |
| 4000 | 14.86 ms | **9.59 ms** | 162 |

SIMD 大约 **1.5–1.8×** 快，约 2.2 µs/体/步（1000 boxes）。
渲染侧是单个 InstancedMesh → 4000 个 box 也只有 1 个 draw call。
---

## ECS（bitECS，本轮）

`app/ecs_demo.html` + `app/ecs_demo.js` — bitECS 0.4 的 5k–100k 实体基准。

- components 是 **SoA**：`Position:{x,y,z}`, `Velocity:{x,y,z}`, `Size`, `Color` 都是 `Float32Array(n)`
- `addEntity` + `addComponent` 建实体；一个 query 系统 `query(world, [Position, Velocity])` 做积分 + 立方体反弹
- 渲染是**一个 InstancedMesh**，每帧直接往 `instanceMatrix.array` 填对角线和平移（不 new Matrix4/Vector3）
- `window.__ecsState()` → `{count, ecsMs, fps}`；`window.__ecsSetCount(n)` 重建；`node tools/ecs_test.mjs`

| entities | ECS ms/frame | fps |
|---:|---:|---:|
| 5,000 | 0.14 ms | 180 |
| 20,000 | 0.37 ms | 180 |
| 50,000 | 1.02 ms | 180 |
| 100,000 | 2.29 ms | 175 |

100k 实体约 2.3 ms/帧（含 query 迭代 + 积分 + 反弹）。
---

## 音频（Howler，本轮）

`app/audio_demo.html` + `app/audio_demo.js` — Howler 2.2.4。

- 4 个 Howl：`blip` / `thud` / `pluck` / `chord`（loop）；`pool` 24/8/8
- **声音在页面内用 JS 合成 WAV 字节 → base64 data URI → `new Howl({src:[uri]})`** —— 没有 `.wav` 网络请求，
  IDM 这类下载管理器不会弹出下载（之前的 `./audio/*.wav` 会被它截走）
- 14 个球在 2D 框里弹，撞左右墙触发 blip（rate 按 x 映射 0.75–1.6），限流 24/s（防止 mixer 被刷爆）
- `window.__audioState()` → `{loaded, plays, playsPerSec, usingWebAudio}`；`node tools/audio_test.mjs`：loaded 4/4, usingWebAudio true, play() 0.03–0.05 ms/次, plays/s ≈ 10
- `serve.mjs` 所有响应加 `Content-Disposition: inline` + `X-Content-Type-Options: nosniff`（减少被下载管理器盯上）
---

## 编辑器 GUI + Tauri 文件系统（本轮）

`app/editor.html` + `app/editor.js`：

- three WebGPURenderer + **TransformControls** 手柄（移动 / 旋转 / 缩放整个模型）；`tc.getHelper()` 加进场景
- **Tweakpane 4.0.5** 面板：model 下拉 / mode / 光照 exposure / light / wireframe / 重置变换
- `window.__editorState()`、`__editorLoad(name)`、`__editorMove(x,y,z)`、`__editorSetMode(mode)`
- `node tools/editor_test.mjs`：ready ✓，state loaded:true，切 rotate + move(1,2,3) 生效，Tweakpane 面板已挂载

**Tauri 真正接上文件系统**（`src-tauri/src/lib.rs`）：

```
save_model_file(name, contents)  -> <app_data_dir>/models/<name>.html  返回路径
list_model_files()               -> Vec<String>  (*.html)
read_model_file(name)            -> contents
```

- 烘焙台的「保存为模型」仍写 localStorage；在 Tauri 里再 invoke `save_model_file` 写到真实磁盘（状态栏显示路径）
- 「已保存的模型」下拉里会多出 `💾 xxx.html`（来自 `list_model_files`），选中 → `read_model_file` → 回填 textarea
- 没走官方 fs/dialog 插件：用 Rust `std::fs` 命令，绕开 Tauri 2 的权限 scope 配置；`cargo check` 通过
- 浏览器（非 Tauri）下这些 invoke 不执行，行为不变（model_probe 回归通过）
---

## 收尾：缓存 / 实例化 / CSG 颜色 / 硬边平滑

### 7 增量缓存（xxhash-wasm + idb）
- `doBake` 现在是 async：`key = 'bake-v1:' + xxh.h64ToString(src)` → IndexedDB（idb）里查 → 命中直接拿 baked 对象
- 没命中才调 `bakeModel`，把整个结果 structuredClone 存进去（typed arrays 都保留）
- `window.__cacheStats` → `{hits, misses, lastMs, lastHit}`；报告底部多一行 `cache hit/miss · x ms`
- 实测：第一次 82.8 ms（miss）→ 第二次 **2.6 ms**（hit）

### 8 Instancing（three BatchedMesh）
- `app/batched_demo.html`：一份 chest geometry（2779 顶点）× N 个实例 → 1 个 BatchedMesh draw call
- `perObjectFrustumCulled = true`（three 内建的逐对象剔除）；`window.__batchState()` → `{count, fps}`
- 250 → 180 fps · 1000 → 133 fps（初始抖动）· 4000 → 180 fps

### 9 GPU-driven 剔除（workbench，已接）
- workbench 的 meshlet 剔除改成 **GPU compute**：每帧写 6 个视锥平面到 uniform，compute pass 跑
  `@workgroup_size(64)` 的内核：对每个 meshlet 的 bounding sphere 做 6 个平面测试 → `vis[i] = 0/1`（storage buffer）
- 渲染：每个 meshlet 一次 `drawIndexed(count, 1, firstIndex, 0, i)`（`firstInstance = i`）；
  顶点着色器用 `@builtin(instance_index)` 读 `vis[inst]`，不可见的把顶点打到 clip 外（`vec4(2,2,2,1)`）展开为退化
- **没有 CPU readback**：CPU 只提交 compute + 71 个 draw；可见性判断在 GPU 上
- 测试用 `window.__readVis()` 异步读回计数验证：zoom 1 → 71/71；zoom 0.2 → **40/71**（之前 CPU 版本是 41/70，meshlet 数因 uv 改动变了）
- 进一步：同帧 **compute 压缩 + 一次 `drawIndexedIndirect`**（已接）
  - visibility compute → **offsets pass**（1 个 workgroup，单线程前缀和 → 写 `indirect[0] = 可见索引总数`）
  - → **scatter pass**（每 meshlet 一个 workgroup，64 线程把可见 meshlet 的索引搬进 compacted index buffer）
  - 渲染：`setIndexBuffer(cullCompactBuf); drawIndexedIndirect(cullIndirectBuf, 0)` → **每模型 1 个 draw call**
  - 实测：zoom 1 → indexCount 12744（全可见）；zoom 0.2 → vis 40/71，indexCount **7197**，instanceCount 1
  - `window.__readIndirect()` 读回 `{indexCount, instanceCount}`
### 10 CSG 多颜色（manifold originalID）
- CSG 的每个子体改成 `toManifold(tmp).asOriginal()` → 每个有独立 originalID，颜色按子体记在 Map 里
- 布尔之后对 `getMesh()` 的 `runOriginalID` / `runIndex`：按 triangle run 把顶点颜色写成来源子体的颜色
- `pipe.html`：外圆柱 `#7fb3c8` 蓝、内圆柱 `#e08a3c` 橙 → 布尔后内壁是橙色（截图可见）

### 1 的尾巴：硬边平滑（toCreasedNormals）
- `<h-model smooth="40">` → 对 weld 后的网格跑 three 的 `toCreasedNormals(geo, 40°)` → 再 weld
- 需要给 index.html 加 import map（`three` → `vendor/three/three.module.js`）
- 实测 chest 加 smooth="40"：welded verts 2779 → **2824**（平滑后按法线重新分组）
- TSL 材质还没做
### TSL 材质（补上最后一个 ❌）

- `three_demo.js` 里加了 **`MeshStandardNodeMaterial` + TSL**：
  ```js
  const g8 = floor(uv().mul(8));
  const pat = mix(vec3(0.55, 0.64, 0.78), vec3(1, 1, 1), mod(g8.x.add(g8.y), 2));
  tslMaterial.colorNode = attribute('color', 'vec3').mul(pat);
  ```
- 页面底部有「TSL 材质: off/on」按钮；`window.__threeSetTsl(true)` 也可切
- 切回原材质时恢复 glTF 材质（`userData.baseMat`）
- 实测：chest tsl:true → 154 fps；换 vase 后 tsl 仍开 → 172 fps（WebGPU backend）
### 尾巴：前缀和改成并行 scan
- `CULL_OFFSETS_WGSL` 从单线程 workgroup 改成 **256 线程 Hillis-Steele 并行 scan**（workgroup 共享内存 + barrier）
- 分块处理（>256 个 meshlet 也能跑）：`base` 用 `workgroupUniformLoad(&vals[255])` 取块内总和，保持 Tint 一致性分析通过
- 行为验证：`__readVis()` 后手算 Σ counts(可见 meshlet) 与 `__readIndirect().indexCount` 完全一致（例：39 可见 → 7005）
---

## 打包：一个免 npm 的便携包

- `node start.mjs [port] [--no-open]` → 纯 Node 内置模块起静态服务器 + 打开默认浏览器（默认 8140）
  - 浏览器端所有库都在 `app/vendor/`（three r187 WebGPU、rapier、manifold、bitecs、tweakpane、howler、xxhash、idb…）→ 不联网、不需要 npm install
  - Windows 有 `start.cmd`（双击即可）
- `node tools/pack.mjs` → 生成 `dist/hypha-model/`：app/ + exports/ + start + 纯 node 的 tools（serve/bake/bake_lib），共 89 个文件 15.4 MB
  - 打包后 zip：`dist/hypha-model-0.1.0.zip` ≈ 5.0 MB
- 便携包里 `node tools/bake.mjs my.html` 还能用（要 Node 22+ 和本机 Edge，走 CDP）
- 需要 npm 的 node 工具（export_gltf 用 @gltf-transform/core，bvh 用 three-mesh-bvh）没打进便携包
- GitHub Release `v0.1.0`（https://github.com/jxb01/hypha-model/releases/tag/v0.1.0）附件：
  - `hypha-model-0.1.0.zip` 5.0 MB — 便携 zip（解压 → start.cmd）
  - `hypha-model-0.1.0.exe` 7.0 MB — `npx tauri build --no-bundle` 构建的 **Tauri 独立桌面应用**（Windows，2m19s），双击窗口标题「Hypha Model · 模型烘焙台」
- 也可以直接 `git clone` 后 `node start.mjs`

### 验证
- dist 服务器 8150 起 → index / three_demo / physics_demo / ecs_demo / editor / audio_demo / batched_demo 全 200
- `model_probe http://127.0.0.1:8150/index.html?model=chest` → ready:true，bake 55.7 ms，报告正常
---

## 游戏 vertical slice：星尘收集（app/game_demo.html + game_demo.js）

把已有零件拧成一个最小可玩闭环：

- **输入**：WASD（相机 yaw 相对方向）、鼠标 pointer lock 视角（yaw/pitch）、Space 跳、Shift 冲刺
- **角色控制**：Rapier `createCharacterController` + capsule(0.5, 0.3) kinematic body，autostep / snapToGround
  - 固定 60 Hz 步进（累积器，最多 5 步/帧）
- **bitECS**：Player / Pos / Spin / Star 组件 + star spin 系统；玩家 Pos 每步同步
- **碰撞事件**：12 颗星各有一个 Rapier 传感器 ball collider（`ActiveEvents.COLLISION_EVENTS` + `ActiveCollisionTypes.ALL`）
  → `EventQueue.drainCollisionEvents` → 收集 → `removeEntity` + removeRigidBody + HUD/音效
- **动画**：wave.lod0.glb 的 AnimationMixer 播 wave clip
- **音频**：Howler，blip 用页内 WAV data URI（无音频请求）
- **场景**：ground + grid + 5 个 crate（静态碰撞体）+ 12 颗 star
- HUD：⭐ 分数 / 12、toast、fps/grounded/speed；点击遮罩进 pointer lock
- 测试 API：`window.__gameState()`, `__gameSetKey(code,down)`, `__gameTeleport(x,z)`, `__gameStarPositions()`, `__gameLook(dx,dy)`

`node tools/game_test.mjs` 实测（headless Edge，180 fps）：

```
initial   pos [0,0.82,0] grounded true
W 900ms   pos [0,0.82,-3.68] speed 4.4
jump      pos y 1.95 grounded false jumps 1
landed    pos [0,0.82,-3.96] grounded true
teleport→star  score 1 / 12, sounds 1, starsLeft 11
```
---

## 内容层 v2：3 关 · 星灵敌人 · 红心 · 菜单/暂停/存档

- 新敌人模型 `app/models/wisp.html`（sphere + cone + torus，3168 tris）→ `exports/wisp.lod0/1/2.glb`
- `LEVELS` 数据：3 张关卡的 stars / crates / enemies / hearts
  - 1 · 星尘草原：10⭐ · 1 星灵 · 1 ❤
  - 2 · 星灵回廊：12⭐ · 3 星灵 · 1 ❤
  - 3 · 暗影星界：12⭐ · 5 星灵 · 2 ❤
- **敌人 AI**：距玩家 < 8m 追击（速度 1.3 → 2.1），否则绕出生点 1.6m 小圈巡逻；接触 < 1.05 → 扣 1 血 + 1.2s 无敌 + 红闪
- **红心**：距离 < 0.8 且 hp < 5 → +1 血
- **状态机**：menu / playing / paused / levelclear / gameover；Esc 或指针锁定丢失 → 暂停
  - 主菜单（关卡列表 + 最佳时间 + 锁）、暂停、过关（下一关 →）、失败（再来一次）
- **存档** localStorage `hypha.game.save.v1`：`unlocked` + `best` 时间；过关写，重新打开还在
- HUD：关卡名 · ❤️×5 · ⭐ n/total · 计时；toast / 受击红闪 / fps

`node tools/game_test.mjs` 实测：

```
start L0            hp 3 score 0 total 10 enemies 1 hearts 1 unlocked 1
W 800ms             pos z -3.31
jump                y 1.95 grounded false
star collected      score 1 (hp 2, 被星灵追上)
enemy hit           hp 1, invuln 0.95, sounds 3
heart heal          hp 2, hearts 0
restarted L0        hp 3 score 0
collect all         phase levelclear score 10 unlocked 2
start L1            phase playing level 1 hp 3 total 12 enemies 3
Esc                 phase paused · overlay 已暂停
```
---

## 回到引擎层：`app/engine/` 公共运行时

之前的 sample 各写各的 loop —— 现在抽出一层可复用的 engine：

| 文件 | 导出 | 内容 |
|---|---|---|
| `engine/engine.js` | `Engine` | WebGPURenderer + scene + camera + 灯光、固定步长循环（`onFixed` / `onUpdate` / `onResize`）、fps/frame/time |
| `engine/input.js` | `Input` | keys、named actions（`bind/down/pressed/moveAxes`）、pointer-lock 鼠标 delta |
| `engine/physics.js` | `Physics`, `Character` | Rapier：`addGround/addBox/addSphere/addCharacter/raycast/tag/onContact`；character controller 封装 |
| `engine/assets.js` | `Assets`, `makeWav` | `model('crate')` 缓存 GLTF；`synth()` 页内 WAV → Howl |
| `engine/ecs.js` | `ECS` | bitECS 包装：spawn / add / remove / destroy / query / has / tick |
| `engine/index.js` | 全部 | 唯一入口 |

- API 文档：`docs/ENGINE.md`
- 新示例 `app/engine_demo.html` + `engine_demo.js` **只用 Engine API**：`addGround`、40 个动态刚体（addBox fixed:false）、
  `addCharacter` + `input` 绑定、`onFixed` 里读输入、ECS 的 6 个旋转水晶
- 实测 `node tools/engine_test.mjs`：ready ✓ 180 fps · bodies 40 · orbs 6
  - W 800ms → pos z 0.05 → -1.78；jump → y 2.12 grounded false；landed → y 0.82
- `game_demo` 是内容层示例（还用自己的循环）；剩下能迁到 engine 层的：scene-graph 绑定、材质/LOD、存档、UI
---

## 引擎层补齐：场景绑定 / 序列化 / 音频总线 / UI / LOD + game_demo 迁移

- **EntityScene** `engine.entities`: `attach(eid, obj3d)` / `get` / `detach` / `clear` / `sync(ecs)`（Pos→position, Spin→rotation.y）
- **序列化 + Prefabs**: `engine.useECS(ecs)` → `engine.serialize()` → `{v:1, entities:[{e,c}]}` → `engine.restore(snap)`；
  `engine.prefabs.define(name,{components,view})` + `spawn(name,{x,y,z})`
- **AudioBus** `engine.audio`: `setMaster/setGroup/mute/play(howl,{group,rate,volume})`
- **UI** `engine.ui`: 自带 DOM + 注入样式 —— `setHud/setStat/toast/flash/showOverlay/hideOverlay/q/on`
- **LOD** `engine.assets.lodModel(name, distances)` → THREE.LOD (lod0@0 / lod1@6 / lod2@12)
- **`game_demo.js` 迁移到引擎**：不再有自己的 renderer/loop/input；改用 engine.input / physics / ECS / entities / ui / audio；
  内容部分（3 关、星灵 AI、红心、存档）没变
- 验证：`engine_test` → serialize 6 entities ✓ · prefab spawn + sync (2,1,2) ✓ · ui ✓ · lod 3 levels ✓ · W/jump 正常
  `game_test` → 全流程仍然通过（levelclear unlocked 2 → L1 → Esc paused）

还没进引擎的：自研 workbench 的 meshlet GPU 剔除（three 侧只有内建 frustum culling + LOD）、bake/UV/CSG 管线
---

## 引擎层 v3：bake 管线 + meshlet GPU 剔除

### `engine/bake.js`
- `bake(src)` / `bakeUrl('./models/chest.html')` → baked（parse → weld → UV → CSG → LOD → meshlets）
- `toGeometry(lod)` / `toMesh(baked, lod)` / `toMaterial()` / `bakeToObject(src)`
- 实测：`bakeToObject(pipe)` → 160 tris, 80 verts, **2 种颜色**（CSG 多色保留）, lods 3, meshlets 3；chest 4248 tris, 3 lods

### `engine/meshlet.js` — TSL GPU culling
- `createMeshletMesh(baked, 0)` → `{ mesh, update(camera), countVisible(camera) }`
- 做法：**vertex pulling** — `InstancedBufferGeometry`，instance = meshlet，`vertexIndex` → meshlet 顶点表 storage buffer，
  position/normal/color 都从 storage buffer 取；frustum 6 平面 uniform 在顶点着色器里做球测试，不可见→collapse
- 一个 instanced draw；`app/meshlet_demo.html` 新页面
- 实测：71 meshlets / maxV 192 / 4248 tris；近距相机可见 59（CPU 统计只为验证）；180 fps
- 没做：workbench 那套 prefix-sum + 压缩 + drawIndexedIndirect（three 没有该 API）→ 留在自研 workbench 管线
---

## 抗锯齿

- three 侧（engine / three_demo / editor / physics / ecs / batched / meshlet / game_demo）：`new THREE.WebGPURenderer({ antialias: true })` → **4x MSAA**
- 自研 workbench（models_ui.js）：刚补上 **4x MSAA**（sampleCount 4 的 color+depth 纹理，`resolveTarget` 到 canvas）；之前是单 sample
- 没做 TAA / FXAA / 后处理；WebGPURenderer 的 pixelRatio 已取 min(2, devicePixelRatio)