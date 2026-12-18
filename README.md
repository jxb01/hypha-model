# Hypha Model

**给 AI 的 HTML 模型层**：用一个 `<h-model>` 文档描述 3D 模型，引擎负责烘焙、自动优化，WebGPU 立刻显示。

![workbench](docs/workbench.png)

## 为什么

- **模型是文本**：AI 会写 HTML，人能 diff，git 能版本化；不需要 Blender、不需要导出 FBX。
- **参数化**：改一行属性就是新变体；一个程序生成一百个变体。
- **自动优化**：烘焙时做焊接、LOD、AABB，并输出一份可以喂给 AI 的报告。
- **可复现**：同样的源码 + 同样的版本 → 同样的网格。

## 快速开始

```bash
node tools/serve.mjs app 8140
# open http://127.0.0.1:8140/index.html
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

## AI 生成（gen_model.mjs）

```bash
node tools/gen_model.mjs "一个木制的宝箱，带金属包边和锁扣" --name chest --key-file ../hypha/.deepseek_key
```

一句话 → DeepSeek（deepseek-chat）按系统提示里的格式表写 `<h-model>` → headless Edge 里烘焙 →
**失败就把烘焙报错发回给模型重试**（`--iters`，默认 3）→ 成功写 `app/models/<name>.html` + `docs/gen-<name>.png`。

第一个跑通的例子 `chest`（28 parts，4248 tris → LOD 1248 → 1026，bake 38 ms）在 `app/models/chest.html`，
截图 `docs/gen-chest.png`。

闭环里修掉的两个真问题：

- HTML 属性名不分大小写：`h-torus` 的 `R` / `r` 会撞 → 改成 `radius` / `tube`
- `DOMParser('text/html')` 不认识自定义元素的 `<h-box/>` 自闭合写法（后面的兄弟会变成它的子元素，
  变换层层叠加）→ 烘焙前把自闭合 `h-*` 标签规范化成成对标签

另外：相机按报告里的 AABB 自动取景（之前宝箱 3 个单位宽，相机只有 2.7 距离，直接贴脸）。