# 复习（dsh-review）

把学习资料变成三种练法的复习卡，按遗忘曲线安排。

## 它做什么

1. 导入一份资料（Word / SRT / 文本）→ AI 出选择题，并同时生成每个知识点的：
   - 名词大白话解释
   - 费曼提问 + 参考模板 + 对照要点
   - 面试提问 + 「思路拆解 / 结合课堂 / 落地要点」参考框架 + 常见偏差
2. 用「选择题 / 费曼模板 / 面试框架」三种模式练同一批题
3. 答对拉长间隔，答错回到 1 天；一轮结束可重做错题
4. 资料讲不清时，可联网核实，结果标注来源、默认折叠

## 三种模式怎么选

| 模式 | 适合 | 你要做什么 |
|---|---|---|
| 选择题 | 快速过一遍、查漏 | 点选项、提交 |
| 费曼模板 | 把概念讲明白 | 先自己写草稿，再对照模板 |
| 面试框架 | 练判断与表达 | 先按「思路拆解 / 结合课堂 / 落地要点」列草稿，再看参考框架 |

## 命令（给开发者）

Host 侧注册两个命令，前端通过 `ctx.remote.commands.execute()` 调用：

- `review-gen`：`{title, text}` → 返回题目数组的 JSON 文本
- `review-research`：`{question, context}` → 先提炼检索词再联网，返回 `{query, consensus, sources}`

## 数据结构

一道题（存在浏览器的 `dsh-review-materials-v1` 里）：

```json
{
  "id": "imp-xxx-0",
  "material": "imp-xxx",
  "concept": "提案 vs 执行方案",
  "conceptExplain": "大白话解释",
  "q": "题干",
  "options": ["A", "B", "C", "D"],
  "correct": 0,
  "a": "标准答案",
  "hint": "提示",
  "src": "出处",
  "quote": "课堂原话",
  "feynmanQuestion": "…",
  "feynmanTemplate": "…",
  "checkPoints": ["…"],
  "interviewQuestion": "…",
  "opening": "…",
  "bodyPoints": ["…"],
  "closing": "…",
  "pitfall": "…"
}
```

## 排期规则

简化 SM-2：

- 答对：间隔 1 天 → 6 天 → 上次间隔 × ease
- 答错：回到 1 天
- ease 由 2.5 起，按对错微调，最低 1.3

费曼/面试模式的自评也会写进排期（「框架已对齐」= 答对，「下次再练」= 答错）。
