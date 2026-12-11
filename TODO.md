# VoxFlow Engineering TODO & Optimization Roadmap

## P1 — 异步 LLM 润色 Token 消耗与增量替换优化（重点记录）

- [ ] **增量 Diff / 局部替换替代全文全选替换**：
  - 当前 Phase 2 异步润色对整段口述内容做全量 LLM 润色，并通过模拟 `⌘A + ⌘V`（或 `⌘Z + ⌘V`）替换输入框文本。
  - **优化方向**：
    1. 对长段连续口述引入 **VAD 句级切分**，已定稿的前序句子不再重复送入 LLM，仅携带极短的尾部上下文窗口（如最近 1 句），显著降低重复 Token 消耗。
    2. 在支持 macOS Accessibility `AXSelectedTextRange` 的原生应用中，记录 Phase 1 插入的精确字符区间 `[startOffset, endOffset]`，Phase 2 仅计算最小文本 Diff 并局部替换变动区间，彻底消除长文档闪烁并避免依赖 `⌘A`。
    3. 当 ASR 原始输出已经满足标点完整且无口头禅/改口特征时（本地轻量启发式判定），直接跳过远程 LLM 调用，实现零额外 Token 与零延迟。

## P2 — 更低延迟与端侧能力

- [ ] **WebSocket 流式实时 ASR**：边说边将草稿流式写入输入框，松手后仅做最终定稿润色。
- [ ] **端侧本地引擎支持**：集成 `whisper.cpp` / `MLX Whisper`（Apple Silicon 加速）与本地 Ollama / Qwen 小模型，满足离线与高隐私场景。
- [ ] **语音指令编辑模式（Voice Command Mode）**：在任意应用中先选中一段已有文本，按下热键说“把这段翻译成地道英文”或“精简成三点”，自动读取选区并原地替换。
- [ ] **多应用精细化粘贴策略表**：针对远程桌面、虚拟机及特定终端（如 Warp / Ghostty / tmux）提供按 Bundle ID 独立配置粘贴快捷键与延迟。
