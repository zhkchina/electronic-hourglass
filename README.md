# 电子沙漏（微信小程序 Demo）

一个可录屏演示的小程序原型，核心流程：

1. 进入页面直接展示固定沙漏、拍照按钮和三个计时档位（20 秒 / 1 分钟 / 5 分钟）。
2. 在沙漏上半部分中心点击拍照，调用摄像头拍照。
3. 自动进行细腻像素化并量化为 256 色（RGB332），并显示在上半腔体。
4. 点击计时档位后，按所选时长开始漏沙计时。
5. 计时结束后展示 256 色统计的 Top12 占比与色号。

## 目录结构

- `app.json`：小程序全局配置（名称、页面）
- `pages/index/index.*`：主页面（相机 + 图像处理 + 沙漏动画）
- `project.config.json`：微信开发者工具项目配置

## 本地运行

1. 打开微信开发者工具。
2. 选择「导入项目」，目录选当前仓库：
   `/Users/kun/work/codexworks`
3. AppID 可使用测试号（`touristappid`）。
4. 编译后先拍照生成上半腔体像素图，再点击计时档位开始电子沙漏计时。

## 录屏演示建议（30~45 秒）

1. 首页展示：固定沙漏 + 三档计时按钮 + 上半区拍照按钮（3 秒）。
2. 点击拍照按钮，完成拍照并显示像素图（3~5 秒）。
3. 点击计时档位后进入漏沙计时（8~12 秒）。
4. 沙粒在下方方形腔体内按物理约束下落与堆积（8~12 秒）。
5. 动画结束后停留在 Top12 占比和色号列表（8~10 秒）。

## 关键实现说明

- 细腻像素化：动态 block（通常 `1~2px`）并保持画面细节。
- 256 色量化：使用 RGB332（`3/3/2 bits`）得到 256 色。
- 沙流物理：采用二维网格颗粒流（Cellular Automata）规则，包含下落、对角滑移、侧向流动与稳定判定。
- 面积守恒：根据上下腔体面积比反推目标颗粒数，保证下方沙堆面积与上方图片面积接近。
- 验收指标：动画结束输出“面积匹配%”和“颜色匹配%”，并按沉降后的颜色计数输出 Top12。

## 模型调研摘要

- DEM（离散元）精度高，但粒子接触计算量大，不适合小程序实时 Canvas。
- MPM（物质点法）可模拟连续介质与复杂变形，但实现复杂、计算成本高。
- 本 Demo 采用二维网格颗粒流（Cellular Automata）近似，能在小程序实时运行并保留沙堆物理特征。

参考文献/资料：

- [Granular Flow, Annual Review of Fluid Mechanics](https://www.annualreviews.org/content/journals/10.1146/annurev-fluid-010719-060221)
- [The Material-Point Method for Granular Materials](https://www.osti.gov/biblio/10177049)
- [Cellular automata granular flow pattern (APS Highlight)](https://www.aps.org/publishing/journals/highlights/first-cellular-automata-model-reproduces-complex-granular-flow-patterns)
