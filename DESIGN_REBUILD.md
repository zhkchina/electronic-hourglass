# 电子沙漏小程序技术设计文档（可重建版）

## 1. 文档目的

本文件用于让 AI 在不参考历史对话的情况下，直接重建当前版本的「电子沙漏」微信小程序，并保持核心交互、视觉结构、计时精度与算法行为一致。

---

## 2. 产品目标与交互流程

### 2.1 目标
- 进入页面即看到固定沙漏主画面（不需要滚动拖拽）。
- 顶部显示三个计时按钮：`20秒`、`1分钟`、`5分钟`。
- 沙漏上半腔体中心显示 `拍照/重新拍照` 按钮。
- 拍照后自动执行细腻像素化 + 256 色映射。
- 点击计时按钮后开始漏沙动画，并在对应时长结束。
- 结束后仅显示计时完成提示，不展示颜色统计面板。

### 2.2 标准用户流程
1. 进入页面，看到沙漏与三个时间按钮。
2. 点击沙漏上半区中心按钮，打开相机。
3. 拍照成功后，照片固化为像素化 256 色图并填入上半腔体。
4. 点击任一计时按钮，开始漏沙计时。
5. 计时结束后显示“xx计时完成”。

---

## 3. 工程结构

```text
electronic-hourglass/
├── app.js
├── app.json
├── app.wxss
├── pages/
│   └── index/
│       ├── index.json
│       ├── index.wxml
│       ├── index.wxss
│       └── index.js
└── DESIGN_REBUILD.md
```

---

## 4. 全局配置

### 4.1 `app.json`
- 单页面应用：`pages/index/index`
- 导航栏标题：`电子沙漏`
- 深色主题背景

---

## 5. 页面结构（WXML）

### 5.1 主内容层（`cameraVisible=false`）
- 顶部控制栏：
  - 标题
  - `tips` 文案
  - 3 个计时按钮（来自 `timerPresets`）
- 画布区：
  - `hourglassCanvas`：主渲染画布
  - `processCanvas`：离屏图像处理画布（隐藏）

### 5.2 相机遮罩层（`cameraVisible=true`）
- 全屏遮罩容器（极高 `z-index`）
- `<camera />` 预览
- `取消`、`拍照` 两个按钮

---

## 6. 样式要求（WXSS）

- 页面固定满屏，深色渐变背景。
- 控制栏与画布容器使用半透明玻璃拟态样式。
- 计时按钮有选中态（高亮渐变）。
- 相机遮罩必须位于所有内容上层，避免点击被画布拦截。
- 当前版本不展示颜色统计 UI（可保留样式类但不挂载结构）。

---

## 7. 页面状态机

`stage`：
- `idle`：未拍照
- `camera`：相机打开中/已打开
- `processing`：拍照后图像处理中
- `ready`：可开始计时
- `animating`：漏沙进行中
- `done`：计时完成

其他关键状态：
- `cameraVisible`：是否显示相机遮罩
- `selectedDurationSec`：20 / 60 / 300
- `processed`（实例变量）：像素块、调色板、统计信息
- `animation`（实例变量）：仿真状态（已漏数、网格、时间等）

---

## 8. 核心常量（需保持）

```js
const MAX_SIDE = 220;
const TOP_STATS_LIMIT = 12;
const HIGH_RES_GRID_BASE = 146;
const HIGH_RES_GRID_MIN_CELL = 1.45;
const TARGET_GRAINS_DENSITY = 0.62;
const TARGET_GRAINS_MIN = 3200;
const TARGET_GRAINS_MAX = 13000;
const MAX_DYNAMIC_SIM_ITERATIONS = 30;
const MAX_DYNAMIC_SUB_STEPS = 16;
```

计时档位：
```js
[
  { seconds: 20, label: "20秒" },
  { seconds: 60, label: "1分钟" },
  { seconds: 300, label: "5分钟" }
]
```

---

## 9. 几何模型（沙漏）

- 上下腔体均为圆角方形，面积相等。
- 中部细颈连接。
- 关键参数由画布宽高实时计算：
  - `upperSize`
  - `lowerSize = upperSize`
  - `neckWidth = max(3, round(upperSize * 0.018))`
  - `simCell = max(HIGH_RES_GRID_MIN_CELL, lowerSize / HIGH_RES_GRID_BASE)`
  - `simCols`, `simRows`
  - `simNeckStartCol`, `simNeckEndCol`, `simThroatRows`

---

## 10. 图像处理与颜色映射

### 10.1 处理链路
1. `wx.getImageInfo` 获取原图尺寸。
2. 缩放绘制到离屏 `processCanvas`。
3. `getImageData` 读取像素。
4. 按动态 `blockSize` 聚合均值颜色。
5. 使用 `RGB332` 量化到 256 色索引。

### 10.2 RGB332 映射（华丽但不失真）
- 解码 RGB332 得到基础 RGB。
- 线性化（gamma-like）。
- 转 HSL 并做自适应增饱和/提亮。
- 经过 `filmicTonemap`。
- 微暖色偏移（R/G 轻提，B 轻抑）。
- 与原线性颜色混合（`fidelityBlend=0.16`）保证不失真。
- 末端做暗部提升与显示 gamma 调整，避免整体偏暗。

---

## 11. 漏沙顺序与上腔体下移

- 基于块数据构建 `leakQueue`：优先从下往上、中心优先。
- 构建 `rowLeakThresholds`。
- 每帧绘制上腔体时：
  - 已漏出的块不绘制；
  - 根据已完成行数，让剩余图块整体下移；
  - 视觉上符合“底层漏完后上层整体下沉”。

---

## 12. 颗粒仿真模型（CA）

网格：
- `cells: Int16Array(cols * rows)`，`-1` 代表空。

注入：
- 仅从颈部对应 `sourceCols` 顶行空位注入。

单步规则（从下往上遍历）：
1. 能直下则直下；
2. 否则尝试左下/右下（随机顺序）；
3. 再按概率做横向缓流（喉部附近概率更低）；
4. 喉部区域严格限制通行列。

此模型在小程序 Canvas 中可实时运行，兼顾性能与物理感。

---

## 13. 计时精度控制（重点：20秒）

### 13.1 时间驱动释放
- 使用真实 `dt` 累积 `elapsedSec`。
- 目标释放量：`targetReleased = floor((elapsedSec / durationSec) * totalGrains)`。
- 每子步按预算释放，防止超前或滞后。

### 13.2 动态吞吐控制
- `requiredRate = totalGrains / durationSec`
- 动态推导 `simTickIterations` 与 `subSteps`（受上限约束）。
- 上限分别为：
  - `MAX_DYNAMIC_SIM_ITERATIONS = 30`
  - `MAX_DYNAMIC_SUB_STEPS = 16`

### 13.3 高分辨率不破坏 20 秒
- `targetGrains` 不只看密度，还受 20 秒吞吐能力约束：
  - 依据 `throatCols * 30 * MAX_DYNAMIC_SUB_STEPS` 估算可处理容量；
  - 最终 `targetGrains` 取多约束最小值，避免 20 秒漏不完。

---

## 14. 渲染流水线（每帧）

1. `drawBackground`
2. `drawPixelBlocks`（上腔体剩余沙）
3. `drawFlowStream`（颈部细流）
4. `drawSimulationGrid`（下腔体堆积）
5. `drawHourglassFrame`
6. `done` 状态下绘制 `重新拍照` 按钮

---

## 15. 关键 API 约束

必须使用并正确处理：
- `wx.createCameraContext`
- `wx.getSetting` / `wx.authorize` / `wx.openSetting`
- `camera.takePhoto`
- `wx.getImageInfo`
- `wx.createSelectorQuery().fields({ node: true, size: true, rect: true })`
- Canvas2D `drawImage/getImageData/fillRect/clip`

注意：
- 不在 `app.json` 中声明 `permission["scope.camera"]`。
- 权限由运行时链路处理。

---

## 16. 验收标准

- 点击拍照后能拉起真实相机预览，不被图层遮挡。
- 拍照后上腔体出现像素化 256 色图。
- `20秒` 档实际完成时间接近 20 秒（允许很小渲染误差）。
- 颈部沙流宽度与颈部视觉宽度匹配，不应明显过粗。
- 下腔体堆积面积接近上腔体初始沙面积。
- 色调较亮，且主色关系保持，不明显失真。

---

## 17. 给 AI 的重建提示词（可直接用）

请用微信小程序原生语法重建一个单页“电子沙漏”应用，要求：
- 页面包含固定沙漏画面、三档计时按钮（20秒/1分钟/5分钟）、上腔体中央拍照按钮；
- 点击拍照按钮打开相机遮罩层并拍照；
- 拍照后执行细腻像素化与 RGB332 256 色量化，再做“华丽但不失真”色彩映射；
- 点击计时按钮后按选定时长漏沙；
- 使用二维网格 CA 实现沙粒下落、碰撞、滑移、堆积；
- 上腔体要有“底层漏完后整体下移”的视觉行为；
- 上下腔体为等面积方形，颈部细且约束流道；
- 20 秒档必须可在约 20 秒漏完；
- 不引入第三方库；
- 保持深色玻璃拟态 UI；
- 不显示颜色统计面板。

