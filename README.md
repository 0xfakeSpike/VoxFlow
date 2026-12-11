# VoxFlow — 桌面端系统级语音输入法

VoxFlow 是一款面向日常桌面工作的系统级语音输入产品。它在任意桌面应用（微信、Slack、Notion、VS Code、浏览器、终端等）中通过全局快捷键随时唤醒，**不抢占当前输入框焦点**，采用**「高实时 ASR 立即上屏 + 后台异步 LLM 书面化原地替换」**的两阶段管线，并以全类型剪贴板无损保护机制完成文本注入。

---

## 核心设计亮点

1. **系统级输入体验，而非网页录音器**
   - 常驻系统菜单栏（macOS `LSUIElement` / `app.dock.hide()`）。
   - 底部居中悬浮胶囊 HUD 使用 macOS 原生 `NSPanel`（`type: 'panel'`、`focusable: false`、`showInactive()`、`visibleOnFullScreen: true`），自动跟随鼠标所在显示器，全程零焦点抢占。
   - 零外部依赖 Web Audio 合成轻提示音效（Earcons）与 16 频段实时声波动画。

2. **智能单键双模式全局热键**
   - 通过 `uiohook-napi` 实现真实 `keydown` / `keyup` 监听（默认右 `⌥ Option`，可选 `⌥ Option + Space`、`F5`、`⌃⇧Space`）：
     - **长按说话（> 350ms）**：按住开始录音，松开立即上屏。
     - **轻按切换（≤ 350ms）**：自动进入免持模式，再按一次结束。
     - **随时取消**：任意阶段按 `Esc` 立即静默取消并中止后台润色。
   - 无 `uiohook-napi` 环境自动降级为 Electron `globalShortcut`，绝不崩溃。

3. **两阶段异步书面化管线（高实时与高质量兼得）**
   - **Phase 1（延迟敏感）**：16kHz 单声道 WAV 编码 → 本地 RMS/时长静音拦截 → ASR 识别 → **第一时间插入当前光标**，消除等待感。
   - **Phase 2（后台异步，不阻塞）**：异步调用 LLM 书面化引擎（去除口头禅、消解口语改口、中英混排空格、`<transcript>` XML 隔离防指令劫持、按前台应用自动切换风格与个人词表偏置），完成后通过可配置策略原地升级输入框文本：
     - **`全选替换 (⌘A + ⌘V)`**（默认，适合聊天输入框、搜索框与单条消息场景）
     - **`撤销替换 (⌘Z + ⌘V)`**（适合 Notion / VS Code / 邮件等已有大段正文的长文档，不覆盖原有内容）
   - **异步安全护栏**：会话版本号（`sessionGeneration`）+ `AbortController` 确保新一次语音输入永远不被旧润色覆盖；替换前再次校验前台活跃应用，若用户已切换窗口则中止按键替换并将润色结果保留在剪贴板与历史中供一键复制。

4. **全类型剪贴板无损保护与跨输入法粘贴**
   - 注入前完整备份 `text` / `html` / `rtf` / `image` 全类型剪贴板内容，粘贴完成后等待可配置延迟（默认 320ms），确认期间未被用户手动改写后无损还原。
   - macOS 使用物理虚拟键码 `key code 9 using command down`（而非 `keystroke "v"`），即使在中文拼音输入法激活状态下也能稳定粘贴。

5. **单 Key 开箱即用（OpenRouter 多模态）+ 多引擎兼容**
   - OpenRouter 可以共用一个 API Key。语音模型通过 `input_audio` 接收 WAV，润色模型处理转写文本，两者可在设置中分别选择。
   - 同时完整支持 **OpenAI Whisper**、**Groq 极速 Whisper**、**DeepSeek / Ollama / 自定义 OpenAI 兼容接口** 以及 **免 Key 本地 Demo 模式**。

---

## 快速在 macOS 上运行

Apple Silicon（M 系列）Mac 可以从 [GitHub Releases](https://github.com/0xfakeSpike/VoxFlow/releases/latest) 下载 arm64 DMG。打开磁盘映像，将 VoxFlow 拖入「应用程序」，启动后在「设置 → 模型」配置语音服务。

从源码启动：

```bash
npm ci
npm start
```

从项目根目录运行上述命令。桌面端会读取本地 `.env`。首次配置可以参考 `.env.example`，也可以在「设置 → 模型」填写 API Key 并测试连接。免 Key 体验模式使用内置示例文本演示输入流程。

### 打包为独立 macOS `.app` / `.dmg`

```bash
npm run package:mac
```

### macOS 首次授权说明

1. **麦克风权限**：首次按快捷键触发录音时系统弹窗允许，或在控制台点击「去授权」。
2. **辅助功能权限（Accessibility）**：用于全局热键与跨应用模拟 `⌘V` / `⌘A` 自动上屏。前往「系统设置 → 隐私与安全性 → 辅助功能」勾选运行宿主（开发态为 Terminal / Electron，打包后为 VoxFlow）。未授权时产品仍可用，会自动降级为剪贴板复制 + HUD 一键复制提示。

---

## 开发与测试命令

```bash
npm run typecheck   # 主进程 + 渲染进程全量 TypeScript 严格校验
npm run build       # 编译主进程/Preload + Vite 双入口打包
npm test            # 运行 Vitest 单元与集成测试
npm run dev         # 热重载开发模式
```

---

## 目录结构

```text
src/
├── shared/               # 跨进程共享纯逻辑（类型、默认配置、热键状态机、WAV编码/静音门、Prompt护栏）
├── main/                 # Electron 主进程（OS 热键、前台应用识别、剪贴板安全注入、两阶段 AI 管线、托盘与浮窗）
├── preload/              # HUD 与 Dashboard 的安全 contextBridge 桥接
└── renderer/
    ├── audio/            # 16kHz Web Audio 采集、16频段实时频谱、零依赖 Earcons 提示音合成
    ├── hud/              # 非激活底部悬浮胶囊 HUD
    └── dashboard/        # 控制台（输入页按时间倒序显示口述记录，支持搜索及原文对照，设置页管理快捷键、引擎与词表）
tests/                    # Vitest 自动化测试套件
```

---

## 后续演进 TODO（Roadmap）

详见 [TODO.md](./TODO.md)，重点包括：
- **异步替换的 Token 消耗与长文档增量 Diff 优化**：当前 Phase 2 异步润色采用全量重润色 + 全选/撤销替换；后续改为句级分片、前缀缓存与局部选区 Diff 替换，大幅降低长段连续口述时的 Token 消耗与视觉闪烁。
- **流式边说边出字**：接入 WebSocket 流式 ASR，在用户松手瞬间即输出首版草稿。
- **端侧离线隐私模式**：集成 `whisper.cpp` / `MLX Whisper` + 本地小模型，支持断网使用。
- **选中文本语音指令（Voice Command Mode）**：读取选中文本后口述“改正式一点 / 翻译成英文”原地改写。
