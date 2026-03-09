const MAX_SIDE = 220;
const TOP_STATS_LIMIT = 12;
const HIGH_RES_GRID_BASE = 146;
const HIGH_RES_GRID_MIN_CELL = 1.45;
const TARGET_GRAINS_DENSITY = 0.62;
const TARGET_GRAINS_MIN = 3200;
const TARGET_GRAINS_MAX = 13000;
const MAX_DYNAMIC_SIM_ITERATIONS = 30;
const MAX_DYNAMIC_SUB_STEPS = 16;
const TIMER_PRESETS = [
  { seconds: 20, label: "20秒" },
  { seconds: 60, label: "1分钟" },
  { seconds: 300, label: "5分钟" }
];

Page({
  data: {
    stage: "idle",
    tips: "请先拍照，再选择计时开始",
    photoPath: "",
    paletteStats: [],
    statsTitle: "256 色分布（Top12）",
    timerPresets: TIMER_PRESETS,
    selectedDurationSec: 0,
    cameraVisible: false
  },

  onReady() {
    this.cameraCtx = wx.createCameraContext();
    this.canvasReady = this.initCanvases();
  },

  onUnload() {
    this.stopAnimation();
  },

  async initCanvases() {
    await new Promise((resolve) => setTimeout(resolve, 20));

    return new Promise((resolve, reject) => {
      const query = wx.createSelectorQuery();
      query.select("#hourglassCanvas").fields({ node: true, size: true, rect: true });
      query.select("#processCanvas").fields({ node: true, size: true });
      query.exec((result) => {
        const main = result && result[0];
        const process = result && result[1];

        if (!main || !main.node || !process || !process.node) {
          reject(new Error("Canvas 初始化失败"));
          return;
        }

        const dpr = this.getDpr();
        this.hourglassCanvas = main.node;
        this.hourglassCtx = this.hourglassCanvas.getContext("2d");
        this.hourglassCanvas.width = main.width * dpr;
        this.hourglassCanvas.height = main.height * dpr;
        this.hourglassCtx.scale(dpr, dpr);

        this.processCanvas = process.node;
        this.processCtx = this.processCanvas.getContext("2d");
        this.processCanvas.width = 1;
        this.processCanvas.height = 1;

        this.canvasSize = { width: main.width, height: main.height };
        this.canvasRect = { left: main.left || 0, top: main.top || 0 };
        this.geometry = this.buildGeometry(main.width, main.height);
        this.renderIntro();
        resolve();
      });
    });
  },

  getDpr() {
    try {
      if (wx.getWindowInfo) {
        return wx.getWindowInfo().pixelRatio || 1;
      }
      return wx.getSystemInfoSync().pixelRatio || 1;
    } catch (error) {
      return 1;
    }
  },

  formatDuration(seconds) {
    if (seconds === 20) {
      return "20秒";
    }
    if (seconds === 60) {
      return "1分钟";
    }
    if (seconds === 300) {
      return "5分钟";
    }
    if (seconds >= 60) {
      return `${Math.round(seconds / 60)}分钟`;
    }
    return `${seconds}秒`;
  },

  handleCanvasTap(event) {
    if (this.data.stage === "processing" || this.data.stage === "animating" || this.data.cameraVisible) {
      return;
    }
    const point = this.getCanvasTapPoint(event);
    if (!this.geometry) {
      return;
    }
    if (!point) {
      this.handleCapturePhoto();
      return;
    }
    const rect = {
      x: this.geometry.captureBtnX,
      y: this.geometry.captureBtnY,
      w: this.geometry.captureBtnW,
      h: this.geometry.captureBtnH
    };
    const inCaptureBtn = point.x >= rect.x && point.x <= rect.x + rect.w
      && point.y >= rect.y && point.y <= rect.y + rect.h;
    const inUpperChamber = point.x >= this.geometry.upperX
      && point.x <= this.geometry.upperX + this.geometry.upperSize
      && point.y >= this.geometry.upperY
      && point.y <= this.geometry.upperY + this.geometry.upperSize;
    if (inCaptureBtn || inUpperChamber) {
      this.handleCapturePhoto();
    }
  },

  getCanvasTapPoint(event) {
    const detail = (event && event.detail) || {};
    if (Number.isFinite(detail.x) && Number.isFinite(detail.y)) {
      return this.normalizeCanvasPoint(detail.x, detail.y);
    }
    if (Number.isFinite(detail.localX) && Number.isFinite(detail.localY)) {
      return this.normalizeCanvasPoint(detail.localX, detail.localY);
    }
    const touch = (event && event.changedTouches && event.changedTouches[0])
      || (event && event.touches && event.touches[0]);
    if (!touch) {
      return null;
    }
    if (Number.isFinite(touch.x) && Number.isFinite(touch.y)) {
      return this.normalizeCanvasPoint(touch.x, touch.y);
    }
    const left = (this.canvasRect && this.canvasRect.left) || 0;
    const top = (this.canvasRect && this.canvasRect.top) || 0;
    const rawX = Number.isFinite(touch.clientX) ? touch.clientX : touch.pageX;
    const rawY = Number.isFinite(touch.clientY) ? touch.clientY : touch.pageY;
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
      return null;
    }
    return this.normalizeCanvasPoint(rawX - left, rawY - top);
  },

  normalizeCanvasPoint(rawX, rawY) {
    if (!this.canvasSize) {
      return { x: rawX, y: rawY };
    }
    const dpr = this.getDpr();
    let x = rawX;
    let y = rawY;
    if (x > this.canvasSize.width + 1 || y > this.canvasSize.height + 1) {
      x = rawX / dpr;
      y = rawY / dpr;
    }
    return {
      x,
      y
    };
  },

  handleSelectDuration(event) {
    if (this.data.stage === "processing" || this.data.stage === "animating") {
      return;
    }

    const seconds = Number(event.currentTarget.dataset.seconds || 0);
    if (!seconds) {
      return;
    }

    if (!this.processed) {
      this.setData({
        selectedDurationSec: seconds,
        tips: `已选择${this.formatDuration(seconds)}，请先拍照`
      });
      return;
    }

    this.setData({
      selectedDurationSec: seconds,
      stage: "ready",
      paletteStats: []
    }, () => this.startAnimation());
  },

  handleCapturePhoto() {
    if (this.data.stage === "processing" || this.data.stage === "animating") {
      return;
    }
    this.openCameraOverlay();
  },

  async openCameraOverlay() {
    const granted = await this.ensureCameraPermission();
    if (!granted) {
      this.setData({
        tips: "未开启摄像头权限，请在小程序设置中允许摄像头访问"
      });
      return;
    }

    this.stopAnimation();
    this.animation = null;
    this.setData({
      stage: "camera",
      cameraVisible: true,
      paletteStats: [],
      tips: "正在打开摄像头..."
    }, () => {
      setTimeout(() => {
        this.cameraCtx = wx.createCameraContext();
      }, 80);
    });
  },

  ensureCameraPermission() {
    if (!wx.getSetting || !wx.authorize) {
      return Promise.resolve(true);
    }

    return new Promise((resolve) => {
      wx.getSetting({
        success: (res) => {
          const auth = res && res.authSetting ? res.authSetting["scope.camera"] : undefined;
          if (auth === true) {
            resolve(true);
            return;
          }
          if (auth === undefined) {
            wx.authorize({
              scope: "scope.camera",
              success: () => resolve(true),
              fail: () => resolve(false)
            });
            return;
          }

          if (!wx.showModal || !wx.openSetting) {
            resolve(false);
            return;
          }
          wx.showModal({
            title: "需要摄像头权限",
            content: "请在设置中开启摄像头权限后再拍照。",
            confirmText: "去设置",
            success: (modalRes) => {
              if (!modalRes.confirm) {
                resolve(false);
                return;
              }
              wx.openSetting({
                success: (settingRes) => {
                  const enabled = settingRes
                    && settingRes.authSetting
                    && settingRes.authSetting["scope.camera"] === true;
                  resolve(!!enabled);
                },
                fail: () => resolve(false)
              });
            },
            fail: () => resolve(false)
          });
        },
        fail: () => resolve(true)
      });
    });
  },

  handleCloseCamera() {
    if (this.data.stage === "processing") {
      return;
    }
    const tip = this.processed
      ? (this.data.selectedDurationSec
        ? `拍照完成，点击${this.formatDuration(this.data.selectedDurationSec)}开始计时`
        : "拍照完成，请选择计时开始")
      : (this.data.selectedDurationSec
        ? `已选择${this.formatDuration(this.data.selectedDurationSec)}，请先拍照`
        : "请先拍照，再选择计时开始");
    this.setData({
      stage: this.processed ? "ready" : "idle",
      cameraVisible: false,
      tips: tip
    });
    this.renderIntro();
  },

  handleTakePhoto() {
    if (this.data.stage === "processing" || !this.data.cameraVisible) {
      return;
    }
    if (!this.cameraCtx) {
      this.cameraCtx = wx.createCameraContext();
    }
    this.setData({
      stage: "processing",
      tips: "拍照中，请稍候..."
    });
    this.cameraCtx.takePhoto({
      quality: "high",
      success: (res) => this.onPhotoCaptured(res.tempImagePath),
      fail: () => {
        this.setData({
          stage: "camera",
          cameraVisible: true,
          tips: "拍照失败，请重试"
        });
      }
    });
  },

  handleCameraInitDone() {
    if (this.data.cameraVisible && this.data.stage === "camera") {
      this.setData({
        tips: "摄像头已就绪，请拍照"
      });
    }
  },

  handleCameraError(event) {
    const errMsg = event && event.detail && event.detail.errMsg ? event.detail.errMsg : "未知错误";
    this.setData({
      tips: `摄像头预览失败：${errMsg}`
    });
  },

  async onPhotoCaptured(tempImagePath) {
    if (!tempImagePath) {
      throw new Error("未获取到有效照片");
    }

    this.setData({
      photoPath: tempImagePath,
      cameraVisible: false,
      tips: "正在进行细腻像素化与 256 色量化..."
    });

    try {
      await this.processPhoto(tempImagePath);
      this.animation = null;
      const tip = this.data.selectedDurationSec
        ? `拍照完成，点击${this.formatDuration(this.data.selectedDurationSec)}开始计时`
        : "拍照完成，请选择计时开始";
      this.setData({
        stage: "ready",
        paletteStats: [],
        tips: tip
      });
      this.renderIntro();
    } catch (error) {
      this.processed = null;
      this.setData({
        stage: "idle",
        photoPath: "",
        paletteStats: [],
        tips: "图像处理失败，请重新拍照"
      });
      this.renderIntro();
    }
  },

  handleRetake() {
    this.stopAnimation();
    this.processed = null;
    this.animation = null;

    this.setData({
      stage: "idle",
      photoPath: "",
      paletteStats: [],
      selectedDurationSec: 0,
      cameraVisible: false,
      tips: "请先拍照，再选择计时开始"
    });

    this.renderIntro();
  },

  async processPhoto(imagePath) {
    await this.canvasReady;

    const imageInfo = await this.getImageInfo(imagePath);
    const maxSide = Math.min(MAX_SIDE, Math.max(140, Math.floor(this.geometry.upperSize * 1.2)));
    const size = this.fitImageSize(imageInfo.width, imageInfo.height, maxSide);
    const imageData = await this.drawToProcessCanvas(imagePath, size.width, size.height);
    this.processed = this.extract256Blocks(imageData, size.width, size.height, this.geometry.targetGrains);
  },

  getImageInfo(src) {
    return new Promise((resolve, reject) => {
      wx.getImageInfo({
        src,
        success: resolve,
        fail: reject
      });
    });
  },

  fitImageSize(width, height, maxSide) {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    return {
      width: Math.max(48, Math.floor(width * scale)),
      height: Math.max(48, Math.floor(height * scale))
    };
  },

  drawToProcessCanvas(src, width, height) {
    this.processCanvas.width = width;
    this.processCanvas.height = height;

    return new Promise((resolve, reject) => {
      const image = this.processCanvas.createImage();
      image.onload = () => {
        this.processCtx.clearRect(0, 0, width, height);
        this.processCtx.drawImage(image, 0, 0, width, height);
        resolve(this.processCtx.getImageData(0, 0, width, height));
      };
      image.onerror = reject;
      image.src = src;
    });
  },

  extract256Blocks(imageData, width, height, targetCount) {
    const safeTarget = Math.max(300, targetCount || 5000);
    const blockSize = Math.max(1, Math.ceil(Math.sqrt((width * height) / safeTarget)));
    const blocks = [];
    const counts = new Array(256).fill(0);
    const pixels = imageData.data;

    for (let y = 0; y < height; y += blockSize) {
      for (let x = 0; x < width; x += blockSize) {
        let r = 0;
        let g = 0;
        let b = 0;
        let c = 0;

        for (let dy = 0; dy < blockSize && y + dy < height; dy += 1) {
          for (let dx = 0; dx < blockSize && x + dx < width; dx += 1) {
            const index = ((y + dy) * width + (x + dx)) * 4;
            r += pixels[index];
            g += pixels[index + 1];
            b += pixels[index + 2];
            c += 1;
          }
        }

        const rgb = [Math.round(r / c), Math.round(g / c), Math.round(b / c)];
        const colorIndex = this.toRgb332Index(rgb);
        counts[colorIndex] += 1;
        blocks.push({
          x,
          y,
          size: blockSize,
          colorIndex,
          centerDistance: Math.abs(x + blockSize * 0.5 - width * 0.5)
        });
      }
    }

    const leakQueue = [...blocks].sort((a, b) => b.y - a.y || a.centerDistance - b.centerDistance || Math.random() - 0.5);
    leakQueue.forEach((block, rank) => {
      block.leakRank = rank;
    });

    const rowCountMap = new Map();
    blocks.forEach((block) => {
      rowCountMap.set(block.y, (rowCountMap.get(block.y) || 0) + 1);
    });
    const rowKeysDesc = [...rowCountMap.keys()].sort((a, b) => b - a);
    const rowLeakThresholds = [];
    let accumulated = 0;
    rowKeysDesc.forEach((rowY) => {
      accumulated += rowCountMap.get(rowY);
      rowLeakThresholds.push(accumulated);
    });

    const paletteHex = new Array(256).fill("").map((_, index) => this.rgbToHex(this.fromRgb332Index(index)));
    const total = blocks.length;

    return {
      width,
      height,
      blocks,
      leakQueue,
      blockSize,
      rowLeakThresholds,
      counts,
      paletteHex,
      total,
      targetCount: safeTarget,
      topStats: this.buildTopStats(counts, total)
    };
  },

  toRgb332Index(rgb) {
    const r = Math.max(0, Math.min(7, Math.round((rgb[0] / 255) * 7)));
    const g = Math.max(0, Math.min(7, Math.round((rgb[1] / 255) * 7)));
    const b = Math.max(0, Math.min(3, Math.round((rgb[2] / 255) * 3)));
    return (r << 5) | (g << 2) | b;
  },

  fromRgb332Index(index) {
    const redBase = ((index >> 5) & 0x07) / 7;
    const greenBase = ((index >> 2) & 0x07) / 7;
    const blueBase = (index & 0x03) / 3;

    const redLinear = Math.pow(redBase, 0.92);
    const greenLinear = Math.pow(greenBase, 0.92);
    const blueLinear = Math.pow(blueBase, 0.92);

    const hsl = this.rgbToHsl(redLinear, greenLinear, blueLinear);
    const saturationGain = 1.06 + (1 - hsl.s) * 0.2;
    const lightnessGain = 1.12 - hsl.s * 0.03;
    hsl.s = this.clamp01(hsl.s * saturationGain);
    hsl.l = this.clamp01(hsl.l * lightnessGain + 0.04);

    let [redTone, greenTone, blueTone] = this.hslToRgb(hsl.h, hsl.s, hsl.l);
    redTone = this.filmicTonemap(redTone);
    greenTone = this.filmicTonemap(greenTone);
    blueTone = this.filmicTonemap(blueTone);

    redTone = this.clamp01(redTone * 1.03 + 0.015);
    greenTone = this.clamp01(greenTone * 1.01 + 0.012);
    blueTone = this.clamp01(blueTone * 0.995 + 0.008);

    const fidelityBlend = 0.16;
    redTone = redTone * (1 - fidelityBlend) + redLinear * fidelityBlend;
    greenTone = greenTone * (1 - fidelityBlend) + greenLinear * fidelityBlend;
    blueTone = blueTone * (1 - fidelityBlend) + blueLinear * fidelityBlend;

    const shadowLift = 0.04;
    const displayGamma = 0.84;
    redTone = this.clamp01(Math.pow(this.clamp01(redTone * 1.05 + shadowLift), displayGamma));
    greenTone = this.clamp01(Math.pow(this.clamp01(greenTone * 1.05 + shadowLift), displayGamma));
    blueTone = this.clamp01(Math.pow(this.clamp01(blueTone * 1.05 + shadowLift), displayGamma));

    return [Math.round(redTone * 255), Math.round(greenTone * 255), Math.round(blueTone * 255)];
  },

  clamp01(value) {
    return Math.max(0, Math.min(1, value));
  },

  filmicTonemap(value) {
    const x = this.clamp01(value);
    const numerator = x * (2.25 * x + 0.03);
    const denominator = x * (2.4 * x + 0.59) + 0.14;
    return this.clamp01(numerator / denominator);
  },

  rgbToHsl(red, green, blue) {
    const maxValue = Math.max(red, green, blue);
    const minValue = Math.min(red, green, blue);
    const lightness = (maxValue + minValue) * 0.5;

    if (maxValue === minValue) {
      return { h: 0, s: 0, l: lightness };
    }

    const delta = maxValue - minValue;
    const saturation = lightness > 0.5
      ? delta / (2 - maxValue - minValue)
      : delta / (maxValue + minValue);

    let hue = 0;
    if (maxValue === red) {
      hue = (green - blue) / delta + (green < blue ? 6 : 0);
    } else if (maxValue === green) {
      hue = (blue - red) / delta + 2;
    } else {
      hue = (red - green) / delta + 4;
    }
    hue /= 6;

    return { h: hue, s: saturation, l: lightness };
  },

  hslToRgb(hue, saturation, lightness) {
    if (saturation <= 0) {
      return [lightness, lightness, lightness];
    }

    const q = lightness < 0.5
      ? lightness * (1 + saturation)
      : lightness + saturation - lightness * saturation;
    const p = 2 * lightness - q;
    const red = this.hueToRgb(p, q, hue + 1 / 3);
    const green = this.hueToRgb(p, q, hue);
    const blue = this.hueToRgb(p, q, hue - 1 / 3);
    return [red, green, blue];
  },

  hueToRgb(p, q, t) {
    let hue = t;
    if (hue < 0) {
      hue += 1;
    }
    if (hue > 1) {
      hue -= 1;
    }
    if (hue < 1 / 6) {
      return p + (q - p) * 6 * hue;
    }
    if (hue < 1 / 2) {
      return q;
    }
    if (hue < 2 / 3) {
      return p + (q - p) * (2 / 3 - hue) * 6;
    }
    return p;
  },

  rgbToHex(rgb) {
    return `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  },

  buildTopStats(counts, total) {
    return counts
      .map((count, colorIndex) => ({
        colorIndex,
        count
      }))
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_STATS_LIMIT)
      .map((item) => ({
        hex: this.rgbToHex(this.fromRgb332Index(item.colorIndex)),
        count: item.count,
        percent: ((item.count / Math.max(total, 1)) * 100).toFixed(2)
      }));
  },

  startAnimation() {
    if (!this.processed) {
      return;
    }
    const durationSec = this.data.selectedDurationSec || 20;
    const durationLabel = this.formatDuration(durationSec);

    this.stopAnimation();
    const simulation = this.createSimulationState();
    const throatCols = Math.max(1, simulation.sourceCols.length);
    const requiredRate = this.processed.total / Math.max(1, durationSec);
    const minIterationsByRate = Math.ceil(requiredRate / (throatCols * 30 * 0.82));
    const simTickIterations = Math.max(this.geometry.simTickIterations, Math.min(MAX_DYNAMIC_SIM_ITERATIONS, minIterationsByRate));
    const minSubStepsAt30 = Math.max(1, Math.ceil(requiredRate / (throatCols * 30)));
    this.animation = {
      phase: "leaking",
      leaked: 0,
      elapsedSec: 0,
      simulation,
      simTickIterations,
      requiredRate,
      throatCols,
      minSubStepsAt30,
      lastTick: Date.now(),
      streamColorIndex: 0
    };

    this.setData({
      stage: "animating",
      paletteStats: [],
      tips: `${durationLabel}计时中...`
    });

    this.renderScene();
    this.animationTimer = setInterval(() => this.tick(), 33);
  },

  stopAnimation() {
    if (this.animationTimer) {
      clearInterval(this.animationTimer);
      this.animationTimer = null;
    }
  },

  tick() {
    if (!this.animation || !this.processed) {
      return;
    }

    const now = Date.now();
    const dtRaw = Math.max(0.001, (now - this.animation.lastTick) / 1000);
    const dtClock = Math.min(0.25, dtRaw);
    this.animation.lastTick = now;

    if (this.animation.phase === "leaking") {
      const baseIterations = this.animation.simTickIterations || this.geometry.simTickIterations;
      const simSteps = Math.max(1, Math.min(72, Math.round(baseIterations * (dtClock / (1 / 30)))));
      const baseSubSteps = Math.max(1, Math.round(simSteps / 6));
      const requiredSubSteps = Math.ceil(
        (this.animation.requiredRate * dtClock) / Math.max(1, this.animation.throatCols)
      );
      const subSteps = Math.max(
        baseSubSteps,
        Math.min(MAX_DYNAMIC_SUB_STEPS, Math.max(this.animation.minSubStepsAt30, requiredSubSteps))
      );
      const dtSub = dtClock / subSteps;
      const simStepsPerSub = Math.max(1, Math.floor(simSteps / subSteps));

      let released = 0;
      let moved = 0;
      for (let i = 0; i < subSteps; i += 1) {
        released += this.releaseSand(dtSub);
        moved += this.stepSimulation(simStepsPerSub);
      }
      const remainSteps = simSteps - simStepsPerSub * subSteps;
      if (remainSteps > 0) {
        moved += this.stepSimulation(remainSteps);
      }
      const sim = this.animation.simulation;

      if (released === 0 && moved === 0) {
        sim.stableTicks += 1;
      } else {
        sim.stableTicks = 0;
      }

      const durationSec = Math.max(1, this.data.selectedDurationSec || 20);
      const settleNeed = durationSec <= 20 ? 1 : 2;
      const releaseComplete = sim.releaseCursor >= Math.floor(this.processed.total * 0.995);
      const durationReached = this.animation.elapsedSec >= durationSec;

      if (releaseComplete && durationReached && sim.stableTicks >= settleNeed) {
        this.animation.phase = "done";
        this.finishAnimation();
      }
    }

    this.renderScene();
  },

  createSimulationState() {
    const g = this.geometry;
    const cols = g.simCols;
    const rows = g.simRows;
    const sourceCols = [];
    for (let col = g.simNeckStartCol; col <= g.simNeckEndCol; col += 1) {
      sourceCols.push(col);
    }
    sourceCols.sort((a, b) => Math.abs(a - g.simNeckCenterCol) - Math.abs(b - g.simNeckCenterCol));

    return {
      cols,
      rows,
      cells: new Int16Array(cols * rows).fill(-1),
      sourceCols,
      releaseCursor: 0,
      stableTicks: 0
    };
  },

  releaseSand(dt) {
    const sim = this.animation.simulation;
    const durationSec = Math.max(1, this.data.selectedDurationSec || 20);
    this.animation.elapsedSec = Math.min(durationSec, this.animation.elapsedSec + dt);
    const targetReleased = Math.floor((this.animation.elapsedSec / durationSec) * this.processed.total);
    let budget = Math.max(0, targetReleased - sim.releaseCursor);

    let released = 0;

    while (budget > 0 && sim.releaseCursor < this.processed.total) {
      const block = this.processed.leakQueue[sim.releaseCursor];
      const injected = this.tryInjectGrain(block.colorIndex);
      if (!injected) {
        break;
      }

      this.animation.streamColorIndex = block.colorIndex;
      sim.releaseCursor += 1;
      released += 1;
      budget -= 1;
    }

    this.animation.leaked = sim.releaseCursor;
    return released;
  },

  tryInjectGrain(colorIndex) {
    const sim = this.animation.simulation;
    for (let i = 0; i < sim.sourceCols.length; i += 1) {
      const col = sim.sourceCols[i];
      const idx = col;
      if (sim.cells[idx] === -1) {
        sim.cells[idx] = colorIndex;
        return true;
      }
    }
    return false;
  },

  stepSimulation(iterations = 1) {
    let moved = 0;
    for (let i = 0; i < iterations; i += 1) {
      moved += this.stepSimulationOnce();
    }
    return moved;
  },

  stepSimulationOnce() {
    const sim = this.animation.simulation;
    const { cols, rows, cells } = sim;
    const g = this.geometry;
    let moved = 0;

    for (let row = rows - 2; row >= 0; row -= 1) {
      const colStart = Math.random() < 0.5 ? 0 : cols - 1;
      const colEnd = colStart === 0 ? cols : -1;
      const colStep = colStart === 0 ? 1 : -1;
      const diagDirs = Math.random() < 0.5 ? [-1, 1] : [1, -1];

      for (let col = colStart; col !== colEnd; col += colStep) {
        const idx = row * cols + col;
        const colorIndex = cells[idx];
        if (colorIndex < 0) {
          continue;
        }

        const nextRow = row + 1;
        const inThroatRegion = nextRow <= g.simThroatRows;
        const belowIdx = idx + cols;
        const canDownInThroat = !inThroatRegion || (col >= g.simNeckStartCol && col <= g.simNeckEndCol);
        if (canDownInThroat && cells[belowIdx] === -1) {
          cells[belowIdx] = colorIndex;
          cells[idx] = -1;
          moved += 1;
          continue;
        }

        let shifted = false;
        for (let i = 0; i < diagDirs.length; i += 1) {
          const dir = diagDirs[i];
          const nextCol = col + dir;
          if (nextCol < 0 || nextCol >= cols) {
            continue;
          }
          if (inThroatRegion && (nextCol < g.simNeckStartCol || nextCol > g.simNeckEndCol)) {
            continue;
          }
          const diagIdx = belowIdx + dir;
          if (cells[diagIdx] === -1) {
            cells[diagIdx] = colorIndex;
            cells[idx] = -1;
            moved += 1;
            shifted = true;
            break;
          }
        }
        if (shifted) {
          continue;
        }

        const lateralProb = row <= g.simThroatRows + 2 ? 0.04 : 0.18;
        if (Math.random() < lateralProb) {
          for (let i = 0; i < diagDirs.length; i += 1) {
            const dir = diagDirs[i];
            const nextCol = col + dir;
            if (nextCol < 0 || nextCol >= cols) {
              continue;
            }
            if (row <= g.simThroatRows && (nextCol < g.simNeckStartCol || nextCol > g.simNeckEndCol)) {
              continue;
            }
            const sideIdx = idx + dir;
            const downSideIdx = sideIdx + cols;
            if (cells[sideIdx] === -1 && cells[downSideIdx] === -1) {
              cells[sideIdx] = colorIndex;
              cells[idx] = -1;
              moved += 1;
              break;
            }
          }
        }
      }
    }

    return moved;
  },

  finishAnimation() {
    this.stopAnimation();
    const durationLabel = this.formatDuration(this.data.selectedDurationSec || 20);

    this.setData({
      stage: "done",
      tips: `${durationLabel}计时完成`,
      paletteStats: []
    });
  },

  buildGeometry(width, height) {
    const centerX = width / 2;
    const topMargin = 10;
    const bottomMargin = 14;
    const neckHeight = 18;
    const maxSquareByHeight = (height - topMargin - bottomMargin - neckHeight) / 2;
    const upperSize = Math.max(120, Math.floor(Math.min(width - 18, 360, maxSquareByHeight)));
    const upperX = centerX - upperSize / 2;
    const upperY = topMargin;
    const neckWidth = Math.max(3, Math.round(upperSize * 0.018));
    const neckX = centerX - neckWidth / 2;
    const neckY = upperY + upperSize;
    const lowerSize = upperSize;
    const lowerX = upperX;
    const lowerY = neckY + neckHeight;
    const lowerBottomY = lowerY + lowerSize;
    const simCell = Math.max(HIGH_RES_GRID_MIN_CELL, lowerSize / HIGH_RES_GRID_BASE);
    const simCols = Math.max(60, Math.floor(lowerSize / simCell));
    const simRows = Math.max(60, Math.floor(lowerSize / simCell));
    const simWidth = simCols * simCell;
    const simHeight = simRows * simCell;
    const simOffsetX = lowerX + (lowerSize - simWidth) * 0.5;
    const simOffsetY = lowerY + (lowerSize - simHeight) * 0.5;
    const simNeckCenterCol = Math.max(0, Math.min(simCols - 1, Math.round((centerX - simOffsetX) / simCell)));
    const neckColsByWidth = Math.max(1, Math.round(neckWidth / (simCell * 1.8)));
    const throatCols = Math.min(2, neckColsByWidth);
    let simNeckStartCol = throatCols === 1 ? simNeckCenterCol : simNeckCenterCol - 1;
    simNeckStartCol = Math.max(0, Math.min(simCols - throatCols, simNeckStartCol));
    const simNeckEndCol = simNeckStartCol + throatCols - 1;
    const simThroatRows = Math.max(4, Math.round((neckHeight + 8) / simCell));
    const simTickIterations = Math.max(10, Math.min(18, Math.round(720 / simRows)));
    const sourceAreaRatio = (upperSize * upperSize) / (lowerSize * lowerSize);
    const targetGrainsRaw = simCols * simRows * sourceAreaRatio * TARGET_GRAINS_DENSITY;
    const capacityPerSecond = throatCols * 30 * MAX_DYNAMIC_SUB_STEPS * 0.86;
    const targetGrainsByTimer20 = Math.max(2000, Math.floor(capacityPerSecond * 20 * 0.94));
    const targetGrains = Math.floor(
      Math.min(
        TARGET_GRAINS_MAX,
        targetGrainsByTimer20,
        Math.max(TARGET_GRAINS_MIN, targetGrainsRaw)
      )
    );
    const chamberRadius = Math.max(8, Math.round(upperSize * 0.05));
    const funnelSpread = Math.max(8, Math.round(upperSize * 0.1));
    const captureBtnW = Math.max(86, Math.min(132, upperSize * 0.44));
    const captureBtnH = Math.max(32, Math.min(46, upperSize * 0.18));
    const captureBtnX = centerX - captureBtnW / 2;
    const captureBtnY = upperY + upperSize * 0.5 - captureBtnH / 2;

    return {
      centerX,
      upperX,
      upperY,
      upperSize,
      neckX,
      neckY,
      neckWidth,
      neckHeight,
      lowerX,
      lowerY,
      lowerSize,
      lowerBottomY,
      photoRect: {
        x: upperX,
        y: upperY,
        w: upperSize,
        h: upperSize
      },
      liftStartY: lowerY + lowerSize * 0.68,
      simCell,
      simCols,
      simRows,
      simOffsetX,
      simOffsetY,
      simNeckCenterCol,
      simNeckStartCol,
      simNeckEndCol,
      simThroatRows,
      simTickIterations,
      targetGrains,
      chamberRadius,
      funnelSpread,
      captureBtnX,
      captureBtnY,
      captureBtnW,
      captureBtnH
    };
  },

  renderIntro() {
    if (!this.hourglassCtx || !this.geometry) {
      return;
    }

    this.drawBackground();
    if (this.processed) {
      this.drawPixelBlocks(this.geometry.photoRect, 0, true);
    }
    this.drawHourglassFrame();
    this.drawCaptureButton();
  },

  renderScene() {
    if (!this.hourglassCtx || !this.geometry || !this.processed || !this.animation) {
      this.renderIntro();
      return;
    }

    this.drawBackground();

    this.drawPixelBlocks(this.geometry.photoRect, this.animation.leaked, true);
    this.drawFlowStream();
    this.drawSimulationGrid();

    this.drawHourglassFrame();
    if (this.animation.phase === "done") {
      this.drawCaptureButton();
    }
  },

  drawBackground() {
    const { width, height } = this.canvasSize;
    const ctx = this.hourglassCtx;
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "#070b16");
    gradient.addColorStop(0.6, "#16213a");
    gradient.addColorStop(1, "#1d2741");
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  },

  drawHourglassFrame() {
    const ctx = this.hourglassCtx;
    const g = this.geometry;

    ctx.save();
    const glassGradientTop = ctx.createLinearGradient(g.upperX, g.upperY, g.upperX + g.upperSize, g.upperY + g.upperSize);
    glassGradientTop.addColorStop(0, "rgba(203, 213, 225, 0.24)");
    glassGradientTop.addColorStop(1, "rgba(100, 116, 139, 0.06)");
    ctx.fillStyle = glassGradientTop;
    this.drawUpperPath();
    ctx.fill();

    const glassGradientBottom = ctx.createLinearGradient(g.lowerX, g.lowerY, g.lowerX + g.lowerSize, g.lowerY + g.lowerSize);
    glassGradientBottom.addColorStop(0, "rgba(203, 213, 225, 0.19)");
    glassGradientBottom.addColorStop(1, "rgba(100, 116, 139, 0.06)");
    ctx.fillStyle = glassGradientBottom;
    this.drawLowerPath();
    ctx.fill();

    ctx.fillStyle = "rgba(148, 163, 184, 0.22)";
    this.drawNeckPath();
    ctx.fill();

    ctx.strokeStyle = "rgba(203, 213, 225, 0.92)";
    ctx.lineWidth = 1.4;
    this.drawUpperPath();
    ctx.stroke();
    this.drawNeckPath();
    ctx.stroke();
    this.drawLowerPath();
    ctx.stroke();

    ctx.strokeStyle = "rgba(248, 250, 252, 0.26)";
    ctx.lineWidth = 0.8;
    this.drawRoundedRectPath(g.upperX + 3, g.upperY + 3, g.upperSize - 6, g.upperSize - 6, Math.max(4, g.chamberRadius - 3));
    ctx.stroke();
    this.drawRoundedRectPath(g.lowerX + 3, g.lowerY + 3, g.lowerSize - 6, g.lowerSize - 6, Math.max(4, g.chamberRadius - 3));
    ctx.stroke();

    ctx.strokeStyle = "rgba(226, 232, 240, 0.52)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(g.centerX - g.funnelSpread, g.upperY + g.upperSize);
    ctx.lineTo(g.neckX, g.neckY);
    ctx.moveTo(g.centerX + g.funnelSpread, g.upperY + g.upperSize);
    ctx.lineTo(g.neckX + g.neckWidth, g.neckY);
    ctx.moveTo(g.neckX, g.neckY + g.neckHeight);
    ctx.lineTo(g.centerX - g.funnelSpread, g.lowerY);
    ctx.moveTo(g.neckX + g.neckWidth, g.neckY + g.neckHeight);
    ctx.lineTo(g.centerX + g.funnelSpread, g.lowerY);
    ctx.stroke();

    ctx.restore();
  },

  drawCaptureButton() {
    if (!this.hourglassCtx || !this.geometry) {
      return;
    }
    if (this.data.stage === "processing" || this.data.stage === "animating") {
      return;
    }

    const ctx = this.hourglassCtx;
    const g = this.geometry;
    const isRetake = !!this.processed;
    const text = isRetake ? "重新拍照" : "拍照";

    ctx.save();
    const gradient = ctx.createLinearGradient(g.captureBtnX, g.captureBtnY, g.captureBtnX + g.captureBtnW, g.captureBtnY + g.captureBtnH);
    if (isRetake) {
      gradient.addColorStop(0, "rgba(15, 23, 42, 0.92)");
      gradient.addColorStop(1, "rgba(30, 41, 59, 0.92)");
    } else {
      gradient.addColorStop(0, "rgba(59, 130, 246, 0.96)");
      gradient.addColorStop(1, "rgba(139, 92, 246, 0.96)");
    }
    ctx.fillStyle = gradient;
    this.drawRoundedRectPath(g.captureBtnX, g.captureBtnY, g.captureBtnW, g.captureBtnH, g.captureBtnH * 0.5);
    ctx.fill();

    ctx.lineWidth = 1;
    ctx.strokeStyle = isRetake ? "rgba(148, 163, 184, 0.72)" : "rgba(255, 255, 255, 0.44)";
    this.drawRoundedRectPath(g.captureBtnX, g.captureBtnY, g.captureBtnW, g.captureBtnH, g.captureBtnH * 0.5);
    ctx.stroke();

    ctx.fillStyle = isRetake ? "#E2E8F0" : "#FFFFFF";
    ctx.font = "600 16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, g.captureBtnX + g.captureBtnW * 0.5, g.captureBtnY + g.captureBtnH * 0.5 + 0.5);
    ctx.restore();
  },

  drawUpperPath() {
    const g = this.geometry;
    this.drawRoundedRectPath(g.upperX, g.upperY, g.upperSize, g.upperSize, g.chamberRadius);
  },

  drawNeckPath() {
    const g = this.geometry;
    this.drawRoundedRectPath(g.neckX, g.neckY, g.neckWidth, g.neckHeight, Math.max(2, g.neckWidth * 0.45));
  },

  drawLowerPath() {
    const g = this.geometry;
    this.drawRoundedRectPath(g.lowerX, g.lowerY, g.lowerSize, g.lowerSize, g.chamberRadius);
  },

  drawRoundedRectPath(x, y, width, height, radius) {
    const ctx = this.hourglassCtx;
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.arcTo(x + width, y, x + width, y + r, r);
    ctx.lineTo(x + width, y + height - r);
    ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
    ctx.lineTo(x + r, y + height);
    ctx.arcTo(x, y + height, x, y + height - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  },

  drawPixelBlocks(rect, leakedCount, clipped) {
    const ctx = this.hourglassCtx;
    const result = this.processed;
    const scale = Math.max(rect.w / result.width, rect.h / result.height);
    const drawW = result.width * scale;
    const drawH = result.height * scale;
    const offsetX = rect.x + (rect.w - drawW) / 2;
    const offsetY = rect.y + (rect.h - drawH) / 2;
    const completedRows = clipped ? this.getCompletedRows(result.rowLeakThresholds, leakedCount) : 0;
    const shiftDown = completedRows * result.blockSize * scale;

    ctx.save();
    if (clipped) {
      this.drawUpperPath();
      ctx.clip();
    }

    result.blocks.forEach((block) => {
      if (clipped && block.leakRank < leakedCount) {
        return;
      }

      ctx.fillStyle = result.paletteHex[block.colorIndex];
      ctx.fillRect(
        offsetX + block.x * scale,
        offsetY + block.y * scale + shiftDown,
        Math.max(1, block.size * scale),
        Math.max(1, block.size * scale)
      );
    });
    ctx.restore();
  },

  getCompletedRows(rowLeakThresholds, leakedCount) {
    let left = 0;
    let right = rowLeakThresholds.length;

    while (left < right) {
      const middle = (left + right) >> 1;
      if (leakedCount >= rowLeakThresholds[middle]) {
        left = middle + 1;
      } else {
        right = middle;
      }
    }

    return left;
  },

  drawFlowStream() {
    if (this.animation.phase !== "leaking") {
      return;
    }

    const ctx = this.hourglassCtx;
    const g = this.geometry;
    const color = this.processed.paletteHex[this.animation.streamColorIndex];
    const streamWidth = Math.max(0.35, Math.min(g.neckWidth - 0.55, g.neckWidth * 0.42));

    ctx.save();
    this.drawNeckPath();
    ctx.clip();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = color;
    ctx.fillRect(g.centerX - streamWidth / 2, g.neckY + 0.5, streamWidth, Math.max(1, g.neckHeight - 1));
    ctx.restore();
  },

  drawSimulationGrid() {
    const ctx = this.hourglassCtx;
    const g = this.geometry;
    const sim = this.animation.simulation;
    const grainPad = Math.max(0.9, g.simCell * 0.58);
    const grainInset = grainPad * 0.5;

    ctx.save();
    this.drawLowerPath();
    ctx.clip();

    for (let row = 0; row < sim.rows; row += 1) {
      let col = 0;
      while (col < sim.cols) {
        const idx = row * sim.cols + col;
        const colorIndex = sim.cells[idx];
        if (colorIndex < 0) {
          col += 1;
          continue;
        }

        let end = col + 1;
        while (end < sim.cols && sim.cells[row * sim.cols + end] === colorIndex) {
          end += 1;
        }

        ctx.fillStyle = this.processed.paletteHex[colorIndex];
        ctx.fillRect(
          g.simOffsetX + col * g.simCell - grainInset,
          g.simOffsetY + row * g.simCell - grainInset,
          (end - col) * g.simCell + grainPad,
          g.simCell + grainPad
        );
        col = end;
      }
    }
    ctx.restore();
  }
});
