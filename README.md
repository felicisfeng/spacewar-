# Tennis for Two // Signal Restored

一款受 1958 年早期电子游戏 **Tennis for Two** 启发的现代浏览器双人项目。它保留原作最有辨识度的侧视球场、抛物线、中央球网与双人角度控制，并加入固定时间步物理、回合计分、触控、合成音效和响应式示波器界面。

这是一种现代重演，不是对原始模拟计算机和示波器硬件的逐指令模拟。

## 玩法

两名玩家分别控制球场两端的固定击球器。调整发射角度，在球进入自己一侧的击球范围时回球。击球方触网、落回己方或首次落地出界时失分。球首次落在对方场内（含压线）后，接球方必须在第二次落地前回击，即使第二次落点在界外。

| 操作 | 玩家 1 | 玩家 2 |
| --- | --- | --- |
| 升高角度 | `W` | `↑` |
| 降低角度 | `S` | `↓` |
| 击球 / 发球 | `Space` | `Enter` |
| 暂停 / 继续 | `P` 或 `Esc` | `P` 或 `Esc` |
| 静音 | `M` | `M` |

先获得 7 分且领先 2 分者赢得比赛。每次击球都需要重新按键。挥空后有 0.2 秒冷却，显示 `HIT WINDOW` 时可以击球。触屏设备提供两侧独立的角度与 HIT 控件，并支持多点触控。

## 技术实现

- **Vite + TypeScript**：模块化项目结构与严格类型检查。
- **Canvas 2D**：球场、预测轨迹、球拍、拖尾和粒子全部程序化绘制。
- **固定 120 Hz 模拟**：显示刷新率变化不会改变重力与落点。
- **连续碰撞检测**：对球网和地面使用前后位置插值，降低高速穿透风险。
- **Web Audio**：实时合成击球、反弹、触网和得分音效。
- **Pointer Events**：键盘与多点触控统一为持续瞄准和击球边沿输入。
- **可访问界面**：原生按钮、键盘焦点、ARIA 比分播报、高对比和减少动态效果支持。

## 本地运行

```bash
pnpm install
pnpm dev
```

检查与构建：

```bash
pnpm typecheck
pnpm test
pnpm build
```

另有 Chromium 和 WebKit 浏览器回归测试，覆盖键盘焦点、跨回合长按、暂停恢复以及横竖屏触控布局。首次运行前用 Playwright 安装对应浏览器。测试会自动启动本机 Vite 服务。

```bash
pnpm exec playwright install chromium webkit
pnpm run test:e2e
```

## 目录结构

```text
src/
├── main.ts                  # 页面、HUD 与游戏装配
├── styles.css              # 示波器视觉、响应式与触控布局
└── game/
    ├── Game.ts             # 状态机、规则、Canvas 渲染
    ├── Game.test.ts        # 发球角度、回击时机、预测轨迹与整场比赛
    ├── InputManager.ts     # 键盘与多点触控
    ├── InputManager.test.ts # 按键重复、重置和按钮焦点
    ├── AudioEngine.ts      # Web Audio 合成音效
    ├── config.ts           # 球场和手感参数
    ├── physics.ts          # 可测试的抛体与碰撞函数
    ├── physics.test.ts     # 网球物理单元测试
    ├── math.ts             # 通用数学工具
    └── types.ts            # 状态类型
```

手感与比赛规则集中在 `src/game/config.ts`：可以调整重力、击球速度、球网高度、反弹系数、角度范围和获胜分数。
