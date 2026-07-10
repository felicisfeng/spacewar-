# Spacewar! Modern Re-entry

一个受 1962 年经典游戏 **Spacewar!** 启发的现代浏览器双人对战版本。项目保留惯性飞行、中央恒星引力、环绕空间与高风险超空间跳跃等核心机制，同时加入现代界面、回合制计分、触控操作和程序化音效；它是重新演绎，而非逐指令模拟原始硬件。

## 玩法

两名玩家在同一屏幕驾驶飞船，利用推进与恒星引力调整轨道，并用鱼雷摧毁对手。飞船和鱼雷越过画面边缘后会从另一侧返回。推进燃料与鱼雷数量每回合有限；超空间可以脱离险境，但连续使用会提高故障风险。每回合 90 秒，先取得 5 分者赢得比赛。

| 操作 | 玩家 1 | 玩家 2 |
| --- | --- | --- |
| 左转 / 右转 | `A` / `D` | `←` / `→` |
| 推进 | `W` | `↑` |
| 开火 | `Space` | `Enter` |
| 超空间 | 左 `Shift` | 右 `Shift` |
| 暂停 / 继续 | `P` 或 `Esc` | `P` 或 `Esc` |

界面同时提供基于 Pointer Events 的屏幕控件，支持多指同时转向、推进和开火。

## 现代实现

- **Vite + TypeScript**：轻量开发与构建流程，游戏状态使用明确的类型模型。
- **Canvas 2D**：飞船、恒星、粒子和星空均由代码实时绘制，无外部图像资源依赖。
- **固定 120 Hz 模拟**：渲染通过 `requestAnimationFrame` 驱动，物理以固定时间步更新，并限制单帧追赶次数。
- **Web Audio**：通过振荡器、噪声、滤波器与声像合成推进、射击、爆炸和跃迁音效。
- **Pointer Events**：键盘与多点触控统一为持续动作和按下边沿输入，失焦或页面隐藏时自动清理状态。
- **独立物理工具**：环绕坐标、最短环面距离、跨边界碰撞、中央引力和可复现随机数均为可测试的纯函数。

## 本地运行

需要 Node.js 环境与 pnpm。

```bash
pnpm install
pnpm dev
```

常用检查与构建命令：

```bash
pnpm typecheck
pnpm test
pnpm build
```

## 目录结构

```text
.
├── index.html                 # Vite 页面入口
├── src/
│   ├── main.ts                # 界面结构、HUD 与游戏装配
│   ├── styles.css             # 响应式界面、画面效果与触控布局
│   └── game/
│       ├── Game.ts            # 游戏循环、规则、物理更新与 Canvas 渲染
│       ├── InputManager.ts    # 键盘、Pointer Events 与边沿输入
│       ├── AudioEngine.ts     # Web Audio 程序化音效
│       ├── config.ts          # 游戏平衡与世界参数
│       ├── math.ts            # 环绕空间、引力、碰撞和随机数工具
│       ├── math.test.ts       # 纯物理单元测试
│       └── types.ts           # 游戏状态类型
├── package.json
└── tsconfig.json
```

## 调整参数

主要玩法参数集中在 `src/game/config.ts` 的 `GAME_CONFIG`：

- `world`：逻辑世界尺寸
- `timing`：120 Hz 固定步长、回合时间、倒计时与追帧上限
- `match`：获胜分数
- `star`：恒星半径、引力强度与最大加速度
- `ship`：转向、推进、速度、燃料、弹药与射击冷却
- `projectile`：鱼雷速度、尺寸与寿命
- `hyperspace`：跃迁冷却、落点限制与递增风险

玩家名称、配色和飞船样式位于同文件的 `PLAYER_META`；界面尺寸与视觉效果在 `src/styles.css`；初始主音量在 `src/main.ts` 创建 `AudioEngine` 时设置。
# spacewar-
# spacewar-
# spacewar-
