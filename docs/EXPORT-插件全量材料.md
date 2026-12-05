# DeepSeek Harness 复习插件 · 全量代码与设计材料

> 用途：交给 Gemini 做增量开发与重构设计。内容自包含，不依赖外部文件。

## 0. 产品是什么

把每天的学习资料（课堂录音转写、课件、笔记）变成第二天会来找你的选择题。

**安装形态**：一个 DSH（DeepSeek Harness）插件包。装好后应用左侧多一行「复习」，点开是整页界面：左边题库、右边答题。

**核心流程**

```
拖入资料(docx / srt / txt / md)
        ↓  AI 出选择题
      题库
        ↓  选资料 + 难度 + 题量
    开始考试
        ↓
答题 → 判卷(本地判对错) → 标准答案 + 原话出处 → 下一题
        ↓
SM-2 排期：答对间隔拉长，答错回到 1 天
```

## 1. 技术约束（重构必须先看）

- **装进 profile 的插件 import 不到 `@deepseek-ai/*` 包**，只能用 Node 内置模块和浏览器原生 API。
- **没有构建步骤**：直接写 `.js`，装上就生效（Host 部分需重启 DSH），因此不能用 JSX，全部 `React.createElement`。
- **唯一依赖是 `react`**（DSH 自带运行时），没有 npm 依赖。
- **Remote 命名空间编译期写死**，第三方插件不能新增，只能用已挂载的（`commands`、`workspaceFiles` 等）。
- **前端调 Host 的通道**：`ctx.remote.commands.execute(agentId, '/命令 参数', [])` → `{ok, value:{result:{kind,text}}}`。
- **命令注册**：`ctx.commands.register({ name, description, input, handler })`；handler 收 `{ agent, rawInput }`，返回 `{kind:'success'|'error', text}`。
- **调模型**：`ctx.subagents.startActivation({ provider:'spawn', label, prompt:[{type:'text',text}], parent:agent, delivery:'caller', signal, agentOptions })`，`await act.result` 得 `{output, stopReason}`；`prompt` 必须是内容块数组。
- **前端服务要在 `inject` 里声明**（`slots`/`remote`/`remote.commands`/`sessions`），否则访问报错。
- **改完必须重启 DSH**（Cmd+Q 重开），刷新页面不生效。

## 2. 文件结构

```
dsh-review/
├── package.json
├── cordis.patch.yml
├── index.js          # Host 半：工具 review_quiz + 命令 review-gen（384 行）
├── client.js         # 前端半：整个界面（962 行，含约 360 行内嵌题库）
├── icon.svg
├── README.md
├── NOTES.md          # 设计决策与踩坑记录
└── docs/DETAIL.md
```

## 3. package.json

```json
{
  "name": "@local/dsh-review",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "按遗忘曲线复习：把学习笔记变成第二天会来找你的题",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./icon": "./icon.svg"
  },
  "files": ["index.js", "client.js", "cordis.patch.yml", "docs", "icon.svg"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": [
        "@deepseek-ai/dsh-client-ui-sidebar",
        "@deepseek-ai/dsh-client-ui-layout"
      ]
    }
  }
}

```

## 4. cordis.patch.yml

```yaml
- insert:
    - id: dsh-review
      name: '@local/dsh-review'

```

## 5. index.js（Host 半·完整）

```js
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = '@local/dsh-review'
export const inject = ['tools', 'commands', 'agents', 'subagents']

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const DIR = join(DSH_HOME, 'review')
const STATE = join(DIR, 'state.json')

const today = () => new Date().toISOString().slice(0, 10)

function shift(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

async function load() {
  try {
    return JSON.parse(await readFile(STATE, 'utf8'))
  } catch {
    return { cards: [], history: [], mastered: {}, created: today() }
  }
}

async function save(data) {
  await mkdir(DIR, { recursive: true })
  await writeFile(STATE, JSON.stringify(data, null, 1), 'utf8')
}

/** 由「判定 + 是否用提示」推导 1–5 分。q 是内部记账，只有对错决定走哪条分支。 */
function deriveQ(verdict, usedHint) {
  if (verdict === 'wrong') return 1
  return usedHint ? 3 : 5
}

function sm2(card, q) {
  let ef = card.ease ?? 2.5
  let reps = card.reps ?? 0
  let interval = card.interval ?? 0

  if (q < 3) {
    reps = 0
    interval = 1
  } else {
    if (reps === 0) interval = 1
    else if (reps === 1) interval = 6
    else interval = Math.max(1, Math.round(interval * ef))
    reps += 1
  }

  ef = Math.max(1.3, ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
  return { ease: Math.round(ef * 1000) / 1000, reps, interval }
}

/** 周测错题的固定回归序列：当日 → 次日 → 第 4 天 → 回归正常 */
function relearnDue(step) {
  if (step <= 1) return today()
  if (step === 2) return shift(1)
  if (step === 3) return shift(3)
  return null
}

function dueCards(data, limit, includeTrivia) {
  const t = today()
  const out = data.cards.filter((c) =>
    c.status !== 'excluded' &&
    (includeTrivia || c.relevance !== 'trivia') &&
    (c.due ?? t) <= t)
  out.sort((a, b) => String(a.due ?? '').localeCompare(String(b.due ?? '')) || (a.reps ?? 0) - (b.reps ?? 0))
  return limit ? out.slice(0, limit) : out
}

function conceptMastered(data, concept) {
  const cards = data.cards.filter((c) => c.concept === concept && c.status === 'active')
  if (!cards.length) return false
  return cards.every((c) => (c.reps ?? 0) >= 4 && (c.last_q ?? 0) >= 3)
}

async function actionToday(args) {
  const data = await load()
  const limit = args.limit ?? 5
  const cards = dueCards(data, limit, args.include_trivia === true)
  const total = dueCards(data, null, args.include_trivia === true).length
  if (!cards.length) return '今天没有到期的问题。'
  const lines = [`今日 ${cards.length} 题（到期共 ${total}，题库 ${data.cards.length}）`, '']
  cards.forEach((c, i) => {
    const tag = c.relearn_step ? `（周测错题重练 ${c.relearn_step}/3）` : ''
    lines.push(`${i + 1}. [${c.id}] ${c.concept}${tag}`)
    lines.push(`   ${c.question}`)
    if (c.hint) lines.push(`   提示（折叠给用户，别直接显示）：${c.hint}`)
  })
  lines.push('', '答完用 review_quiz(action="grade", id=…, verdict="correct|wrong", used_hint=true|false) 判卷。')
  return lines.join('\n')
}

async function actionHint(args) {
  const data = await load()
  const card = data.cards.find((c) => c.id === args.id)
  if (!card) return `没找到这张卡：${args.id}`
  card.hint_opened = (card.hint_opened ?? 0) + 1
  await save(data)
  return card.hint ? `提示：${card.hint}` : '这张卡没有提示。'
}

async function actionGrade(args) {
  const data = await load()
  const card = data.cards.find((c) => c.id === args.id)
  if (!card) return `没找到这张卡：${args.id}`

  const usedHint = args.used_hint === true
  let verdict = args.verdict
  let q = args.q
  if (verdict !== 'correct' && verdict !== 'wrong') {
    if (typeof q === 'number') {
      verdict = q >= 3 ? 'correct' : 'wrong'
    } else {
      return 'verdict 必须是 correct 或 wrong。'
    }
  }
  if (typeof q !== 'number') q = deriveQ(verdict, usedHint)

  const wasRelearn = (card.relearn_step ?? 0) > 0
  let note = ''

  if (verdict === 'wrong') {
    // 周测错题：进入（或退回）固定回归序列
    if (card.origin === 'weekly' || wasRelearn) {
      card.relearn_step = 1
      card.weekly_wrong = true
      card.reps = 0
      card.interval = 1
      card.due = relearnDue(1)
      card.last_q = q
      card.last = today()
      card.weight = Math.min(1.5, Math.round((card.weight ?? 1.2) * 1.2 * 100) / 100)
      note = '周测错题 → 当日重练（第 1/3 步）'
    } else {
      Object.assign(card, sm2(card, q))
      card.due = shift(Math.max(1, card.interval))
      card.last = today()
      card.last_q = q
      note = `答错 → 重置，${card.due} 再见`
    }
    card.hint_streak = 0
  } else {
    // 答对
    if (usedHint) {
      card.hint_streak = (card.hint_streak ?? 0) + 1
    } else {
      card.hint_streak = 0
    }

    if (wasRelearn) {
      card.relearn_step = (card.relearn_step ?? 0) + 1
      const next = relearnDue(card.relearn_step)
      if (next === null) {
        // 三步走完，回归正常 SM-2
        Object.assign(card, sm2(card, q))
        card.relearn_step = 0
        card.weekly_wrong = false
        card.weight = 1.2
        card.due = shift(Math.max(1, card.interval))
        note = `重练完成 → 回归正常间隔，${card.due} 再见`
      } else {
        card.due = next
        note = `重练第 ${card.relearn_step}/3 步 → ${next} 再见`
      }
    } else {
      Object.assign(card, sm2(card, q))
      const eff = Math.max(1, Math.round(card.interval * (card.weight ?? 1.0)))
      card.due = shift(eff)
      note = `答对 → ${card.due} 再见（间隔 ${eff} 天，ease ${card.ease}）`
    }
    card.last = today()
    card.last_q = q
  }

  data.history.push({ id: card.id, q, verdict, used_hint: usedHint, date: today() })
  if (conceptMastered(data, card.concept)) {
    const cooldown = shift(30)
    data.cards.forEach((x) => {
      if (x.concept === card.concept && x.status === 'active') x.due = cooldown
    })
    data.mastered = data.mastered || {}
    data.mastered[card.concept] = today()
    note += `\n★ 整个知识点已掌握：「${card.concept}」冷却 30 天`
  }
  await save(data)

  const parts = [`【${card.concept}】判定：${verdict === 'correct' ? '对' : '错'}`]
  if (usedHint) parts.push('（这题用了提示，记一笔）')
  parts.push(`标准答案：${card.answer}`)
  if (card.source) parts.push(`出处：${card.source}`)
  if (card.quote) parts.push(`原话：「${card.quote}」`)
  parts.push(`→ ${note}`)
  return parts.join('\n')
}

async function actionStats() {
  const data = await load()
  if (!data.cards.length) return '题库是空的。'
  const done = data.cards.filter((c) => (c.reps ?? 0) >= 3).length
  const low = data.cards.filter((c) => (c.weight ?? 1) < 1).length
  const exc = data.cards.filter((c) => c.status === 'excluded').length
  const relearn = data.cards.filter((c) => (c.relearn_step ?? 0) > 0).length
  const hintHeavy = data.cards.filter((c) => (c.hint_streak ?? 0) > 0).length
  return [
    `题库：${data.cards.length} 张`,
    `今天到期：${dueCards(data).length} 张`,
    `复习过 3 次以上：${done} 张`,
    `周测重练中：${relearn} 张`,
    `靠提示答对中：${hintHeavy} 张`,
    `被标不重要：${low} 张`,
    `已排除：${exc} 张`,
    `已掌握知识点：${Object.keys(data.mastered || {}).length} 个`,
    `累计作答：${data.history.length} 次`,
  ].join('\n')
}

/** 周测组卷用：未复原的往期周测错题 */
async function actionPool() {
  const data = await load()
  const pool = data.cards
    .filter((c) => c.weekly_wrong && c.status === 'active')
    .sort((a, b) => (b.relearn_step ?? 0) - (a.relearn_step ?? 0))
  if (!pool.length) return '没有待复原的周测错题。'
  const lines = [`待复原的周测错题 ${pool.length} 张（周测里应占 5 个位置）`, '']
  pool.slice(0, 20).forEach((c, i) => {
    lines.push(`${i + 1}. [${c.id}] ${c.concept}｜重练 ${c.relearn_step ?? 1}/3`)
    lines.push(`   ${c.question}`)
  })
  return lines.join('\n')
}

async function actionImport(args) {
  let cards = args.cards
  if (typeof cards === 'string') {
    try { cards = JSON.parse(cards) } catch { return 'cards 不是合法 JSON。' }
  }
  if (!Array.isArray(cards)) return 'cards 必须是数组。'
  const data = await load()
  const have = new Set(data.cards.map((c) => c.id))
  let added = 0
  for (const c of cards) {
    if (!c || !c.id || !c.question || have.has(c.id)) continue
    data.cards.push({
      concept: '未分类', answer: '', ease: 2.5, reps: 0, interval: 0,
      weight: 1.0, relevance: 'supporting', status: 'active', due: today(), ...c,
    })
    have.add(c.id)
    added += 1
  }
  await save(data)
  return `导入 ${added} 张，题库共 ${data.cards.length} 张。`
}

function buildPrompt(title, text) {
  // 出题密度：约每 600 字 1 道，8–24 道（每次考试再从题库里抽 10–15 道）
  const n = Math.max(8, Math.min(24, Math.round(text.length / 600)))
  return [
    '读下面的课程资料，产出 ' + n + ' 道单项选择题。',
    '（资料共 ' + text.length + ' 字，按约每 600 字 1 道的密度出题）',
    '',
    '只输出一个 JSON 数组，不要任何解释文字，不要使用代码块，不要调用任何工具。',
    '每个元素字段：',
    '  "q": 题干',
    '  "options": 4 个选项，每个不超过 20 字，长度接近',
    '  "correct": 正确选项下标（0-3）',
    '  "a": 完整标准答案',
    '  "hint": 一句方向性提示，不许透露答案',
    '  "src": 资料里的时间点或位置，没有就写资料标题',
    '  "quote": 资料原文里的一句原话',
    '  "concept": 知识点名称（4-8 字）',
    '',
    '规则：正确项必须改写，禁止照抄 a；trivia（具体年份、具体百分比）最多 1 道。',
    '题目要覆盖资料的主要知识点，不要只集中在开头。',
    '',
    '资料标题：' + title,
    '资料正文：',
    text,
  ].join('\n')
}

export function apply(ctx) {
  // 出题命令：借子代理跑模型（临时会话，不落盘）
  ctx.commands.register({
    name: 'review-gen',
    description: '用资料生成题目（内部使用）',
    input: { hint: '<JSON: {title, text}>' },
    handler: async ({ agent, rawInput }) => {
      let payload
      try { payload = JSON.parse(String(rawInput || '{}')) } catch (e) { return { kind: 'error', text: '参数不是合法 JSON' } }
      const title = String(payload.title || '导入资料')
      const text = String(payload.text || '').trim()
      if (text.length < 200) return { kind: 'error', text: '资料太短，至少 200 字' }

      // 继承父代理当前的模型设置
      let agentOptions
      try {
        const cur = agent && agent.model && typeof agent.model.current === 'function' ? agent.model.current() : null
        if (cur && cur.provider && cur.model) {
          agentOptions = { provider: cur.provider, model: cur.model }
          if (cur.reasoningEffort) agentOptions.reasoningEffort = cur.reasoningEffort
        }
      } catch (e) {}

      let act
      try {
        act = await ctx.subagents.startActivation({
          provider: 'spawn',
          label: 'review-gen',
          prompt: [{ type: 'text', text: buildPrompt(title, text.slice(0, 12000)) }],
          parent: agent,
          delivery: 'caller',
          signal: new AbortController().signal,
          ...(agentOptions ? { agentOptions } : {}),
        })
      } catch (e) {
        return { kind: 'error', text: '启动子代理失败：' + (e && e.message ? e.message : String(e)) + (agentOptions ? '' : '（且没取到父模型）') }
      }

      try {
        const r = await act.result
        let out = ''
        if (typeof r === 'string') out = r
        else if (r) {
          const o = r.output
          if (typeof o === 'string') out = o
          else if (Array.isArray(o)) out = o.map((x) => (typeof x === 'string' ? x : (x && (x.text || x.content)) || '')).join('')
          else if (o && typeof o === 'object') out = o.text || JSON.stringify(o)
          if (!out) out = r.text || r.finalText || ''
        }
        out = String(out || '')
        if (!out.trim()) {
          let dump = ''
          try { dump = JSON.stringify(r) } catch (e) { dump = String(r) }
          return { kind: 'success', text: '__RAW__' + dump.slice(0, 1500) + '|model=' + JSON.stringify(agentOptions || null) }
        }
        return { kind: 'success', text: out }
      } catch (e) {
        return { kind: 'error', text: '出题失败：' + (e && e.message ? e.message : String(e)) }
      } finally {
        try { await act.dispose() } catch (e) {}
      }
    },
  })

  ctx.tools.register({
    name: 'review_quiz',
    description: '按遗忘曲线复习。出题前先问用户三件事：题量（少 6 道 / 中 12 道 / 多 20 道）、难度（低/中/高）、题型（单选/多选/填空/简答）。难度管考多深，题型管怎么答。判卷只判对错，答得大体正确就算对，模型负责补充遗漏点且不影响排期。',
    parameters: {
      action: {
        type: 'string',
        required: true,
        description: 'today 列今日题；hint 取提示；grade 判卷；pool 列待复原的周测错题；stats 看进度；import 导入卡片。',
      },
      limit: { type: 'number', description: 'today 返回几道，默认 5。' },
      include_trivia: { type: 'boolean', description: 'today 是否包含 trivia 级题目。' },
      id: { type: 'string', description: 'grade / hint 用的卡片 id。' },
      verdict: { type: 'string', description: 'grade：correct 或 wrong。答得大体正确即 correct。' },
      used_hint: { type: 'boolean', description: 'grade：这次有没有看提示。' },
      q: { type: 'number', description: 'grade：可选，直接给 0-5 分覆盖自动推导。' },
      cards: { type: 'json', description: 'import：卡片数组。' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args) {
      switch (args.action) {
        case 'today': return actionToday(args)
        case 'hint': return actionHint(args)
        case 'grade': return actionGrade(args)
        case 'pool': return actionPool()
        case 'stats': return actionStats()
        case 'import': return actionImport(args)
        default: return 'action 只能是 today / hint / grade / pool / stats / import。'
      }
    },
  })
}

```

## 6. client.js（前端半·完整）

> 第 6 行 `const EMBEDDED = [...]` 是 43 道内置题，数据已省略。

```js
window.__ModuleLoader__.load({
  id: '@local/dsh-review',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    /* ================= 题库（打包进插件，不经过模型） ================= */
    const EMBEDDED = [ /* 43 道内置题，数据省略；卡片结构见第 7 节 */ ]
    const ENABLE_IMPORT = true

    const MATERIALS = [
      { k: '11-23', n: '11-23', d: '人工智能发展史' },
      { k: '11-24', n: '11-24', d: '提案与 Bot 矩阵' },
      { k: '11-25', n: '11-25', d: 'Transformer 与训练' },
    ]

    /* ---------- 导入的题库（存浏览器） ---------- */
    const IMPORTS_KEY = 'dsh-review-materials-v1'
    const loadImports = () => {
      try { return JSON.parse(window.localStorage.getItem(IMPORTS_KEY) || '[]') } catch (e) { return [] }
    }
    const saveImports = (v) => {
      try { window.localStorage.setItem(IMPORTS_KEY, JSON.stringify(v)) } catch (e) {}
    }
    /* 解析"人话格式"：题：/ A. / 答案： */
    function parseLoose(text) {
      const blocks = String(text).split(/\n(?=\s*(?:题|题目|Q)\s*[0-9]*\s*[.、:：])/i)
        .map((b) => b.trim()).filter((b) => b.length > 3)
      const cards = []
      for (const b of blocks) {
        const lines = b.split(/\n/).map((l) => l.trim()).filter(Boolean)
        let q = '', options = [], correct = -1, hint = '', src = '', quote = ''
        for (const line of lines) {
          let m
          if ((m = /^(?:题|题目|Q)\s*[0-9]*\s*[.、:：]\s*(.+)$/i.exec(line))) { q = m[1].trim(); continue }
          if ((m = /^([A-Fa-f])\s*[.、:：)）]\s*(.+)$/.exec(line))) { options.push(m[2].trim()); continue }
          if ((m = /^(?:答案|正确答案|ANSWER)\s*[.、:：]?\s*([A-Fa-f])/i.exec(line))) {
            correct = m[1].toUpperCase().charCodeAt(0) - 65; continue
          }
          if ((m = /^(?:提示|HINT)\s*[.、:：]?\s*(.+)$/i.exec(line))) { hint = m[1].trim(); continue }
          if ((m = /^(?:出处|来源|SRC)\s*[.、:：]?\s*(.+)$/i.exec(line))) { src = m[1].trim(); continue }
          if ((m = /^(?:原话|引用|QUOTE)\s*[.、:：]?\s*(.+)$/i.exec(line))) { quote = m[1].trim(); continue }
          if (!q) { q = line; continue }
          if (!options.length) { quote = quote || line }
        }
        if (q && options.length >= 2 && correct >= 0 && correct < options.length) {
          cards.push({ q, options, correct, a: '', hint, src, quote })
        }
      }
      return cards.length ? { title: '导入资料', cards } : null
    }

    function toIndex(v, len) {
      if (typeof v === 'number' && Number.isFinite(v)) return v
      const s = String(v === undefined || v === null ? '' : v).trim().toUpperCase()
      const m = /^([A-F])(?![A-Z])/.exec(s)
      if (m) return m[1].charCodeAt(0) - 65
      const n = parseInt(s, 10)
      if (Number.isFinite(n)) return n
      return -1
    }

    function normalizeImport(raw, forcedKey) {
      const title = String(raw.title || raw.name || '未命名资料')
      const mm = /^(\d{1,2}-\d{1,2})\s*[·:：]?\s*(.*)$/.exec(title)
      const k = forcedKey || ('imp-' + Date.now().toString(36))
      const n = mm ? mm[1] : title.slice(0, 10)
      const d = mm && mm[2] ? mm[2] : (forcedKey ? '导入资料' : (mm && mm[2]) || '导入资料')
      const cards = (raw.cards || []).map((c, i) => {
        const options = (c.options || c.choices || []).map(String)
        return {
          id: k + '-' + i, material: k, concept: String(c.concept || '导入'),
          q: String(c.q || c.question || c.stem || ''),
          options,
          correct: toIndex(c.correct !== undefined ? c.correct : (c.correctIndex !== undefined ? c.correctIndex : c.answer_index), options.length),
          a: String(c.a || c.answerText || (typeof c.answer === 'string' && c.answer.length > 1 ? c.answer : '')),
          hint: String(c.hint || ''),
          src: String(c.src || c.source || ''),
          quote: String(c.quote || ''),
        }
      }).filter((c) => c.q && c.options.length >= 2 && c.correct >= 0 && c.correct < c.options.length)
      return { k, n, d, cards }
    }

    /* ================= 宿主上下文（apply 时注入） ================= */
    let CTX = null

    const FB_KEY = 'dsh-review-feedback-v1'
    const loadFb = () => {
      try { return JSON.parse(window.localStorage.getItem(FB_KEY) || '{}') } catch (e) { return {} }
    }
    const saveFb = (v) => {
      try { window.localStorage.setItem(FB_KEY, JSON.stringify(v)) } catch (e) {}
    }
    const FB_REASONS = ['资料不相关', '题目有错', '答案不对', '太简单', '太难', '其他']
    const FB_BLOCKING = ['资料不相关', '题目有错', '答案不对']

    const HIDE_KEY = 'dsh-review-hidden-v1'
    const loadHidden = () => {
      try { return JSON.parse(window.localStorage.getItem(HIDE_KEY) || '[]') } catch (e) { return [] }
    }
    const saveHidden = (v) => {
      try { window.localStorage.setItem(HIDE_KEY, JSON.stringify(v)) } catch (e) {}
    }

    const SRC_KEY = 'dsh-review-sources-v1'
    const loadSources = () => {
      try { return JSON.parse(window.localStorage.getItem(SRC_KEY) || '{}') } catch (e) { return {} }
    }
    const saveSource = (k, v) => {
      try { const all = loadSources(); all[k] = v; window.localStorage.setItem(SRC_KEY, JSON.stringify(all)) } catch (e) {}
    }

    /* ---------- DOCX 解析：zip → word/document.xml → 纯文本 ---------- */
    async function inflateRaw(bytes) {
      const ds = new window.DecompressionStream('deflate-raw')
      const stream = new window.Blob([bytes]).stream().pipeThrough(ds)
      return new Uint8Array(await new window.Response(stream).arrayBuffer())
    }

    function stripWordXml(xml) {
      return xml
        .replace(/<w:tab[^>]*\/>/g, ' ')
        .replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }

    async function docxToText(buf) {
      const dv = new DataView(buf)
      let eocd = -1
      const floor = Math.max(0, buf.byteLength - 66000)
      for (let i = buf.byteLength - 22; i >= floor; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
      }
      if (eocd < 0) throw new Error('不是有效的 docx 文件')
      const count = dv.getUint16(eocd + 10, true)
      let p = dv.getUint32(eocd + 16, true)
      for (let i = 0; i < count; i++) {
        if (dv.getUint32(p, true) !== 0x02014b50) break
        const method = dv.getUint16(p + 10, true)
        const compSize = dv.getUint32(p + 20, true)
        const nameLen = dv.getUint16(p + 28, true)
        const extraLen = dv.getUint16(p + 30, true)
        const commentLen = dv.getUint16(p + 32, true)
        const localOff = dv.getUint32(p + 42, true)
        const name = new window.TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen))
        if (name === 'word/document.xml') {
          const lNameLen = dv.getUint16(localOff + 26, true)
          const lExtraLen = dv.getUint16(localOff + 28, true)
          const start = localOff + 30 + lNameLen + lExtraLen
          const data = new Uint8Array(buf, start, compSize)
          const xml = method === 0 ? data : await inflateRaw(data)
          return stripWordXml(new window.TextDecoder().decode(xml))
        }
        p += 46 + nameLen + extraLen + commentLen
      }
      throw new Error('docx 里没有找到正文')
    }

    function candidateIds() {
      const out = []
      try {
        const svc = CTX.get('sessions')
        const es = svc.manager && svc.manager.engagedSessions
        if (es) {
          const keys = typeof es.keys === 'function' ? Array.from(es.keys()) : Object.keys(es)
          out.push(...keys)
        }
        const snap = svc.list && typeof svc.list.getSnapshot === 'function' ? svc.list.getSnapshot() : null
        if (snap && Array.isArray(snap.ids)) out.push(...snap.ids)
      } catch (e) {}
      try {
        const last = window.localStorage.getItem('dsh-review-last-agent')
        if (last) out.push(last)
      } catch (e) {}
      return Array.from(new Set(out.filter(Boolean)))
    }

    function pickAgentId() {
      const svc = CTX.get('sessions')
      // 1) 正在运行/挂载的会话
      try {
        const es = svc.manager && svc.manager.engagedSessions
        if (es) {
          const keys = typeof es.keys === 'function' ? Array.from(es.keys()) : Object.keys(es)
          if (keys.length) return keys[0]
        }
      } catch (e) {}
      // 2) 会话列表快照
      try {
        const snap = svc.list && typeof svc.list.getSnapshot === 'function' ? svc.list.getSnapshot() : null
        if (snap && Array.isArray(snap.ids) && snap.ids.length) return snap.ids[0]
        if (Array.isArray(snap) && snap.length) return snap[0].id || snap[0]
      } catch (e) {}
      // 3) 本地记录的最近一次
      try {
        const last = window.localStorage.getItem('dsh-review-last-agent')
        if (last) return last
      } catch (e) {}
      return null
    }

    /* ================= 本地进度 ================= */
    const LS = 'dsh-review-panel-v1'
    const store = (() => {
      let mem = {}
      try { mem = JSON.parse(window.localStorage.getItem(LS) || '{}') } catch (e) { mem = {} }
      return {
        get() { return mem },
        set(v) { mem = v; try { window.localStorage.setItem(LS, JSON.stringify(v)) } catch (e) {} },
        clear() { mem = {}; try { window.localStorage.removeItem(LS) } catch (e) {} },
      }
    })()
    const todayStr = () => new Date().toISOString().slice(0, 10)
    const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

    function cardState(id) {
      const all = store.get()
      if (!all[id]) all[id] = { ease: 2.5, reps: 0, interval: 0, due: todayStr(), seen: 0 }
      return all[id]
    }
    function grade(id, ok, usedHint) {
      const all = store.get()
      const s = { ...(all[id] || { ease: 2.5, reps: 0, interval: 0, due: todayStr() }) }
      const q = ok ? (usedHint ? 3 : 5) : 1
      if (!ok) { s.reps = 0; s.interval = 1 }
      else {
        if (s.reps === 0) s.interval = 1
        else if (s.reps === 1) s.interval = 6
        else s.interval = Math.max(1, Math.round(s.interval * s.ease))
        s.reps += 1
      }
      s.ease = Math.max(1.3, (s.ease || 2.5) + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
      s.ease = Math.round(s.ease * 1000) / 1000
      s.seen = (s.seen || 0) + 1
      s.lastQ = q
      s.due = shift(Math.max(1, s.interval))
      all[id] = s
      store.set(all)
    }

    /* ================= 样式 ================= */
    const INK = '#1d1d1f', INK2 = '#6e6e73', MUTE = '#a1a1a6', LINE = '#e8e8ed', SOFT = '#f5f5f7'
    const CSS = {
      root: { display: 'flex', height: '100%', minHeight: 0, background: '#fff', color: INK,
              fontFamily: 'inherit', fontSize: '14px', cursor: 'default', userSelect: 'none' },
      left: { width: '248px', flex: '0 0 auto', borderRight: '1px solid ' + LINE, background: '#fcfcfd',
              display: 'flex', flexDirection: 'column', minHeight: 0 },
      leftTop: { padding: '48px 18px 8px' },
      brand: { fontSize: '11px', letterSpacing: '.16em', color: MUTE },
      leftList: { flex: 1, overflowY: 'auto', padding: '6px 10px 10px', minHeight: 0 },
      leftBot: { borderTop: '1px solid ' + LINE, padding: '14px 14px 16px' },
      row: { display: 'flex', alignItems: 'center', gap: '9px', padding: '9px 10px', borderRadius: '8px',
             cursor: 'pointer', userSelect: 'none' },
      rowOn: { background: '#fff', boxShadow: '0 0 0 1px ' + LINE },
      box: { width: '16px', height: '16px', borderRadius: '4px', border: '1.5px solid #b6b6bf', flex: '0 0 auto',
             display: 'grid', placeItems: 'center', fontSize: '10px', color: '#fff', background: '#fff',
             boxSizing: 'border-box' },
      boxOn: { background: INK, borderColor: INK },
      rowName: { fontSize: '13.5px', fontWeight: 500 },
      rowSub: { fontSize: '11px', color: MUTE, marginTop: '1px' },
      cnt: { marginLeft: 'auto', fontSize: '11px', color: MUTE },
      label: { fontSize: '11.5px', color: MUTE, marginBottom: '7px', letterSpacing: '.04em' },
      chips: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '14px' },
      chip: { padding: '6px 11px', borderRadius: '999px', border: '1px solid ' + LINE, background: '#fff',
              fontSize: '12px', cursor: 'pointer', fontFamily: 'inherit', color: INK },
      chipOn: { background: INK, borderColor: INK, color: '#fff' },
      startBtn: { width: '100%', height: '40px', borderRadius: '10px', border: 0, cursor: 'pointer',
                  background: INK, color: '#fff', fontSize: '13.5px', fontWeight: 500, fontFamily: 'inherit' },
      startDim: { background: '#d2d2d7', cursor: 'not-allowed' },

      right: { flex: 1, minWidth: 0, overflowY: 'auto', padding: '48px 48px 60px' },
      wrap: { maxWidth: '620px', margin: '0 auto' },
      kicker: { fontSize: '11px', letterSpacing: '.16em', color: MUTE, marginBottom: '14px' },
      bar: { height: '3px', background: SOFT, borderRadius: '99px', overflow: 'hidden', marginBottom: '26px' },
      barIn: { display: 'block', height: '100%', background: INK, transition: 'width .3s' },
      q: { fontSize: '20px', fontWeight: 600, lineHeight: 1.45, letterSpacing: '-.005em', marginBottom: '22px' },
      opt: { display: 'block', width: '100%', textAlign: 'left', padding: '14px 16px', marginBottom: '9px',
             border: '1px solid ' + LINE, borderRadius: '12px', background: '#fff', color: INK,
             fontSize: '14px', cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1.6,
             outline: 'none', WebkitTapHighlightColor: 'transparent' },
      optOn: { background: '#e9ecf1', borderColor: LINE, fontWeight: 600 },
      optRight: { borderColor: '#1d7a3d', background: '#f3faf5' },
      optWrong: { borderColor: '#c0392b', background: '#fdf5f4' },
      btn: { width: '100%', height: '44px', borderRadius: '11px', border: 0, cursor: 'pointer',
             background: INK, color: '#fff', fontSize: '14.5px', fontWeight: 500, fontFamily: 'inherit', marginTop: '8px' },
      btnDim: { background: '#d2d2d7', cursor: 'not-allowed' },
      btnGhost: { background: SOFT, color: INK },
      hintBtn: { marginTop: '18px', paddingTop: '14px', borderTop: '1px solid ' + LINE, display: 'flex',
                 alignItems: 'center', gap: '7px', cursor: 'pointer', fontSize: '12.5px', color: INK2,
                 background: 'none', border: 0, width: '100%', textAlign: 'left', fontFamily: 'inherit' },
      hintBox: { fontSize: '13px', color: INK2, marginTop: '10px', paddingLeft: '13px',
                 borderLeft: '2px solid ' + LINE, lineHeight: 1.7 },
      fb: { marginTop: '20px', padding: '16px 18px', borderRadius: '12px', background: SOFT },
      fbT: { fontSize: '14.5px', fontWeight: 600, marginBottom: '10px' },
      k: { fontSize: '11.5px', color: MUTE, marginTop: '11px', marginBottom: '2px', letterSpacing: '.04em' },
      v: { fontSize: '13.5px', lineHeight: 1.7 },
      quote: { fontSize: '13px', color: INK2, fontStyle: 'italic', lineHeight: 1.7 },
      big: { fontSize: '44px', fontWeight: 600, letterSpacing: '-.02em' },
      stat: { display: 'flex', gap: '26px', margin: '18px 0 24px', flexWrap: 'wrap' },
      statI: { fontSize: '12px', color: MUTE },
      statN: { display: 'block', fontSize: '19px', color: INK, fontWeight: 600 },
    }

    /* ================= 主面板 ================= */
    function Panel() {
      const [imports, setImports] = useState(loadImports())
      const [impOpen, setImpOpen] = useState(false)
      const [impText, setImpText] = useState('')
      const [impErr, setImpErr] = useState('')
      const [impInfo, setImpInfo] = useState('')
      const [dragOn, setDragOn] = useState(false)
      const [impTitle, setImpTitle] = useState('')
      const [diag, setDiag] = useState('')
      const [genBusy, setGenBusy] = useState(false)
      const [genSlide, setGenSlide] = useState(false)
      const [genDone, setGenDone] = useState(false)
      const [regenKey, setRegenKey] = useState(null)
      const [ctxMenu, setCtxMenu] = useState(null)
      const [hidden, setHidden] = useState(loadHidden())
      const [fb, setFb] = useState(loadFb())
      const [fbOpen, setFbOpen] = useState(false)
      const [fbDone, setFbDone] = useState(null)
      const [sel, setSel] = useState(['11-24'])
      const [all, setAll] = useState(false)           // 综合考试
      const [diff, setDiff] = useState('中')
      const [count, setCount] = useState(12)
      const [screen, setScreen] = useState('setup')   // setup | quiz | result
      const [queue, setQueue] = useState([])
      const [i, setI] = useState(0)
      const [picked, setPicked] = useState(null)
      const [revealed, setRevealed] = useState(false)
      const [ok, setOk] = useState(false)
      const [hintOpen, setHintOpen] = useState(false)
      const [answered, setAnswered] = useState([])

      const allCards = () => EMBEDDED.concat(imports.reduce((a, m) => a.concat(m.cards), []))
      const materialsList = () => MATERIALS.filter((m) => hidden.indexOf(m.k) === -1)
        .concat(imports.filter((m) => hidden.indexOf(m.k) === -1).map((m) => ({ k: m.k, n: m.n, d: m.d })))
      const byMat = (m) => allCards().filter((c) => c.material === m)

      function toggleMat(k) {
        // 从「综合考试」切到具体资料：只保留刚点的那一份
        if (all) { setAll(false); setSel([k]); return }
        setSel((prev) => prev.includes(k)
          ? (prev.length > 1 ? prev.filter((x) => x !== k) : prev)
          : [...prev, k])
      }

      function pool() {
        const t = todayStr()
        const fbNow = loadFb()
        const blocked = (id) => {
          const f = fbNow[id]
          return !!(f && f.v === 'bad' && f.reasons && f.reasons.some((r) => FB_BLOCKING.indexOf(r) !== -1))
        }
        let list = all ? allCards().slice() : allCards().filter((c) => sel.includes(c.material))
        list = list.filter((c) => !blocked(c.id))
        if (!list.length) list = allCards().slice()
        return list.sort((a, b) => {
          const da = cardState(a.id).due, db = cardState(b.id).due
          const oa = da <= t ? 0 : 1, ob = db <= t ? 0 : 1
          if (oa !== ob) return oa - ob
          return da.localeCompare(db)
        })
      }

      function start() {
        const p = pool()
        let q = p.slice(0, count)
        if (q.length < count) q = q.concat(p.slice(0, Math.min(count - q.length, p.length)))
        setQueue(q); setI(0); setPicked(null); setRevealed(false); setHintOpen(false)
        setAnswered([]); setScreen('quiz')
      }

      function submit() {
        const c = queue[i]
        if (picked === null) return
        const good = picked === c.correct
        setOk(good); setRevealed(true)
        grade(c.id, good, hintOpen)
        setAnswered((a) => [...a, { id: c.id, v: good ? 'correct' : 'wrong' }])
      }

      function next() {
        if (i + 1 >= queue.length) { setScreen('result'); return }
        setI(i + 1); setPicked(null); setRevealed(false); setHintOpen(false); setFbOpen(false); setFbDone(null)
      }

      const dueCount = allCards().filter((c) => cardState(c.id).due <= todayStr()).length
      const total = all ? allCards().length : allCards().filter((c) => sel.includes(c.material)).length

      /* ---------- 左侧 ---------- */
      const left = h('div', { style: CSS.left },
        h('div', { style: CSS.leftTop },
          h('div', { style: CSS.brand }, '题库  v7'),
          h('div', { style: { fontSize: '12px', color: MUTE, marginTop: '6px' } },
            `${allCards().length} 张 · 今天到期 ${dueCount}`),
        ),
        h('div', { style: CSS.leftList },
          h('div', {
            style: { ...CSS.row, ...(all ? CSS.rowOn : {}) },
            onClick: () => { setAll(true) },
          },
            h('input', {
              type: 'checkbox', checked: !!all,
              onChange: () => setAll(true),
              onClick: (e) => e.stopPropagation(),
              style: { width: '16px', height: '16px', margin: 0, flex: '0 0 auto',
                       cursor: 'pointer', accentColor: INK },
            }),
            h('span', {},
              h('div', { style: CSS.rowName }, '综合考试'),
              h('div', { style: CSS.rowSub }, '跨全部资料抽题'),
            ),
            h('span', { style: CSS.cnt }, String(allCards().length)),
          ),
          h('div', { style: { height: '8px' } }),
          materialsList().map((m) => {
            const on = !all && sel.includes(m.k)
            const isImp = m.k.indexOf('imp-') === 0
            return h('div', {
              key: m.k, style: { ...CSS.row, ...(on ? CSS.rowOn : {}) },
              onClick: () => toggleMat(m.k),
              onContextMenu: (e) => {
                e.preventDefault()
                setCtxMenu({ x: e.clientX, y: e.clientY, m })
              },
            },
              h('input', {
                type: 'checkbox', checked: !!on,
                onChange: () => toggleMat(m.k),
                onClick: (e) => e.stopPropagation(),
                style: { width: '16px', height: '16px', margin: 0, flex: '0 0 auto',
                         cursor: 'pointer', accentColor: INK },
              }),
              h('span', { style: { minWidth: 0, flex: 1 } },
                h('div', { style: CSS.rowName }, m.n),
                h('div', { style: CSS.rowSub }, m.d),
              ),
              isImp
                ? h('span', { style: CSS.cnt }, regenKey === m.k ? '生成中…' : String(byMat(m.k).length))
                : h('span', { style: CSS.cnt }, String(byMat(m.k).length)),
            )
          }),
          hidden.length > 0 && h('div', {
            style: { marginTop: '8px', textAlign: 'center', fontSize: '11px', color: MUTE, cursor: 'pointer' },
            onClick: () => { setHidden([]); saveHidden([]) },
          }, '恢复 ' + hidden.length + ' 份已删除的资料'),

          ENABLE_IMPORT && h('div', {
            style: { marginTop: '8px', padding: '10px', borderRadius: '8px', border: '1px dashed #d2d2d7',
                     textAlign: 'center', fontSize: '12.5px', color: INK2, cursor: 'pointer' },
            onClick: () => { setScreen('import'); setImpText(''); setImpErr(''); setImpInfo(''); setGenDone(false) },
          }, '＋ 导入资料'),
        ),
        h('div', { style: CSS.leftBot },
          h('div', { style: CSS.label }, '难度'),
          h('div', { style: CSS.chips },
            ['低', '中', '高'].map((d) => h('button', {
              key: d, type: 'button',
              style: { ...CSS.chip, ...(diff === d ? CSS.chipOn : {}) },
              onClick: () => setDiff(d),
            }, d))),
          h('div', { style: CSS.label }, '数量'),
          h('div', { style: CSS.chips },
            [6, 12, 20].map((n) => h('button', {
              key: n, type: 'button',
              style: { ...CSS.chip, ...(count === n ? CSS.chipOn : {}) },
              onClick: () => setCount(n),
            }, n + ' 道'))),
          h('button', {
            type: 'button',
            style: { ...CSS.startBtn, ...(total ? {} : CSS.startDim) },
            disabled: !total,
            onClick: () => { start() },
          }, screen === 'setup' ? '开始考试' : '重新开始'),

        ),
      )

      /* ---------- 右侧 · 设置屏 ---------- */
      const setupView = h('div', { style: CSS.wrap },
        h('div', { style: CSS.kicker }, 'READY'),
        h('div', { style: { fontSize: '26px', fontWeight: 600, letterSpacing: '-.01em', lineHeight: 1.35, marginBottom: '12px' } },
          '开始今日复习'),
        h('div', { style: { fontSize: '14px', color: INK2, lineHeight: 1.8, marginBottom: '26px' } },
          '左侧选资料与难度，点「开始考试」。答对了间隔拉长，答错了重来；用提示答对算对，但下次会来得早一点。'),
        diag && h('pre', {
          style: { marginTop: '20px', padding: '14px', background: SOFT, borderRadius: '10px',
                   fontSize: '11.5px', lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
                   color: INK, fontFamily: 'ui-monospace,Menlo,monospace' },
        }, diag),
        h('div', { style: { display: 'flex', gap: '28px', flexWrap: 'wrap', paddingTop: '18px', borderTop: '1px solid ' + LINE } },
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(total)), '本次可用题目'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(count)), '本轮题量'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, diff), '难度'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, all ? '综合' : sel.join(' / ')), '范围'),
        ),
      )

      /* ---------- 右侧 · 答题屏 ---------- */
      const c = queue[i]
      const quizView = c ? h('div', { style: CSS.wrap },
        h('div', { style: { display: 'flex', alignItems: 'center', marginBottom: '14px' } },
          h('span', { style: CSS.kicker }, `第 ${i + 1} / ${queue.length} 题`),
          h('span', { style: { flex: 1 } }),
          h('span', { style: { fontSize: '11px', color: MUTE } }, c.concept),
        ),
        h('div', { style: CSS.bar }, h('i', { style: { ...CSS.barIn, width: (i / queue.length * 100) + '%' } })),
        h('div', { style: CSS.q }, c.q),

        c.options.map((o, idx) => {
          let st = { ...CSS.opt }
          if (revealed) {
            if (idx === c.correct) st = { ...st, ...CSS.optRight }
            else if (idx === picked) st = { ...st, ...CSS.optWrong }
          } else if (picked === idx) st = { ...st, ...CSS.optOn }
          return h('div', {
            key: idx + '|' + String(picked) + '|' + String(revealed), style: st,
            onClick: () => { if (!revealed) setPicked(idx) },
          }, h('b', { style: { marginRight: '8px' } }, String.fromCharCode(65 + idx) + '.'), o)
        }),

        !revealed && h('button', {
          type: 'button',
          style: { ...CSS.btn, ...(picked === null ? CSS.btnDim : {}) },
          disabled: picked === null,
          onClick: submit,
        }, '提交'),

        h('div', { style: { marginTop: '20px', paddingTop: '14px', borderTop: '1px solid ' + LINE } },
          fbDone === c.id
            ? h('div', { style: { fontSize: '12px', color: '#1d7a3d' } }, '已记录，谢谢')
            : h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', fontSize: '12.5px', color: INK2 } },
                h('span', { style: { cursor: 'pointer' }, onClick: () => markFb(c.id, 'good') }, '👍 优质'),
                h('span', { style: { cursor: 'pointer' }, onClick: () => setFbOpen(!fbOpen) }, '👎 劣质'),
              ),
          fbOpen && fbDone !== c.id && h('div', { style: { display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: '10px' } },
            FB_REASONS.map((r) => h('div', {
              key: r,
              style: { padding: '6px 12px', borderRadius: '999px', border: '1px solid ' + LINE,
                       fontSize: '12px', cursor: 'pointer', color: INK, background: '#fff' },
              onClick: () => markFb(c.id, 'bad', r),
            }, r)),
          ),
        ),

        c.hint && h('div', {},
          h('button', { type: 'button', style: CSS.hintBtn, onClick: () => setHintOpen(!hintOpen) },
            h('span', { style: { fontSize: '10px', display: 'inline-block', transition: 'transform .2s',
                                 transform: hintOpen ? 'rotate(90deg)' : 'none' } }, '▸'),
            '提示（想好了再看）',
          ),
          hintOpen && h('div', { style: CSS.hintBox }, c.hint),
        ),

        revealed && h('div', { style: CSS.fb },
          h('div', { style: { ...CSS.fbT, color: ok ? '#1d7a3d' : '#c0392b' } }, ok ? '答对了' : '答错了'),
          h('div', { style: CSS.k }, '标准答案'),
          h('div', { style: CSS.v }, c.a),
          c.quote && h('div', { style: CSS.k }, '原话'),
          c.quote && h('div', { style: CSS.quote }, '「' + c.quote + '」'),
          c.src && h('div', { style: CSS.k }, '出处'),
          c.src && h('div', { style: { ...CSS.v, fontSize: '12px', color: MUTE } }, c.src),
        ),

        revealed && h('button', { type: 'button', style: CSS.btn, onClick: next },
          i + 1 >= queue.length ? '看结果' : '下一题'),
      ) : h('div', { style: CSS.wrap }, '这一轮没有可用的题目。')

      /* ---------- 右侧 · 结果屏 ---------- */
      const right = answered.filter((a) => a.v === 'correct').length
      const pct = answered.length ? Math.round(right / answered.length * 100) : 0
      const resultView = h('div', { style: CSS.wrap },
        h('div', { style: CSS.kicker }, '本轮结果'),
        h('div', { style: CSS.big }, pct + '%'),
        h('div', { style: { fontSize: '14px', color: INK2, marginTop: '6px' } },
          `答对 ${right} / ${answered.length} 道`),
        h('div', { style: CSS.stat },
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(right)), '答对'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(answered.length - right)), '答错'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(dueCount)), '今天到期'),
        ),
        h('button', { type: 'button', style: CSS.btn, onClick: () => setScreen('setup') }, '再来一轮'),
        h('button', {
          type: 'button', style: { ...CSS.btn, ...CSS.btnGhost },
          onClick: () => {
            if (window.confirm('清空这台浏览器里的复习进度？题库不会丢。')) { store.clear(); setScreen('setup') }
          },
        }, '清空进度'),
      )

      async function diagnose() {
        const out = []
        try {
          const svc = CTX.get('sessions')
          const cands = []
          try {
            const snap = svc.list.getSnapshot()
            out.push('snapshot: ' + JSON.stringify(snap).slice(0, 260))
            const arr = Array.isArray(snap) ? snap
              : (snap && (snap.items || snap.sessions || snap.list)) || []
            if (arr && arr.length) {
              out.push('首项: ' + JSON.stringify(arr[0]).slice(0, 260))
              for (const k of ['agentId', 'id', 'sessionId']) {
                const v = arr[0][k]
                if (v) cands.push([k, v])
              }
            } else {
              out.push('snapshot 里没数组')
            }
          } catch (e) { out.push('getSnapshot 出错: ' + e.message) }

          try {
            const es = svc.manager && svc.manager.engagedSessions
            if (es) {
              const keys = typeof es.keys === 'function' ? Array.from(es.keys()) : Object.keys(es)
              out.push('engagedSessions: ' + JSON.stringify(keys).slice(0, 200))
              if (keys.length) cands.push(['engaged', keys[0]])
            }
          } catch (e) {}

          out.push('候选: ' + JSON.stringify(cands.map((x) => x[0])).slice(0, 120))

          const rc = CTX.remote.commands
          for (const [label, id] of cands) {
            if (!id) continue
            try {
              const r = await rc.execute(id, '/review-probe hello', [])
              out.push('『' + label + '』→ ' + JSON.stringify(r).slice(0, 220))
              if (r && r.ok) { out.push('★ 成功，agengId = ' + id); break }
            } catch (e) {
              out.push('『' + label + '』抛错: ' + (e && e.message ? e.message : String(e)).slice(0, 140))
            }
          }
        } catch (e) {
          out.push('整体出错: ' + (e && e.message ? e.message : String(e)))
        }
        setDiag(out.join('\n'))
      }

      async function runGen(title, text) {
        const ids = candidateIds()
        if (!ids.length) throw new Error('找不到可用的会话')
        const body = JSON.stringify({ title, text: text.slice(0, 12000) })
        let res = null
        let lastErr = ''
        for (const id of ids.slice(0, 8)) {
          let r
          try {
            r = await CTX.remote.commands.execute(id, '/review-gen ' + body, [])
          } catch (e) { lastErr = (e && e.message ? e.message : String(e)).slice(0, 200); continue }
          if (r && r.ok && r.value && r.value.result) {
            res = r.value.result
            try { window.localStorage.setItem('dsh-review-last-agent', id) } catch (e) {}
            break
          }
          const code = r && r.error && r.error.code
          lastErr = code ? code : JSON.stringify(r).slice(0, 160)
        }
        if (!res) throw new Error(lastErr || '所有会话都不可用')
        if (res.kind !== 'success') throw new Error(String(res.text || '').slice(0, 400))
        let raw = String(res.text || '').trim()
        if (raw.indexOf('__RAW__') === 0) throw new Error('子代理返回空内容：' + raw.slice(7, 600))
        raw = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
        const a = raw.indexOf('[')
        const b = raw.lastIndexOf(']')
        if (a === -1 || b === -1) throw new Error('模型没给出题目，返回的是：' + raw.slice(0, 160))
        const arr = JSON.parse(raw.slice(a, b + 1))
        if (!Array.isArray(arr) || !arr.length) throw new Error('模型没有返回题目')
        const m = normalizeImport({ title, cards: arr })
        if (!m.cards.length) {
          throw new Error('收到的 ' + arr.length + ' 道题都不符合格式，样例：' + JSON.stringify(arr[0]).slice(0, 220))
        }
        return m
      }

      function markFb(cardId, v, reason) {
        const all = { ...loadFb() }
        const cur = all[cardId] || { reasons: [] }
        if (v === 'bad' && reason) {
          cur.reasons = Array.from(new Set([...(cur.reasons || []), reason]))
        }
        cur.v = v
        cur.at = new Date().toISOString()
        all[cardId] = cur
        saveFb(all); setFb(all); setFbDone(cardId); setFbOpen(false)
      }

      async function regenerate(m) {
        const src = loadSources()[m.k]
        if (!src) { setImpErr('这份资料没存原文，没法重新出题'); return }
        setRegenKey(m.k); setImpErr('')
        try {
          const nm = await runGen(src.title || (m.n + ' ' + m.d), src.text)
          if (!nm.cards.length) throw new Error('新生成的题目为空，已保留原有题目')
          const merged = { ...nm, k: m.k, cards: nm.cards.map((c) => ({ ...c, id: c.id, material: m.k })) }
          const next = imports.map((x) => (x.k === m.k ? merged : x))
          setImports(next); saveImports(next)
          setImpInfo('已重新生成 ' + merged.cards.length + ' 道题')
        } catch (e) {
          setImpErr('重新出题失败：' + (e && e.message ? e.message : String(e)))
        } finally {
          setRegenKey(null)
        }
      }

      async function generate() {
        setGenBusy(true); setGenDone(false); setImpErr('')
        setImpInfo('AI 正在读资料出题，请稍候…')
        const timer = window.setInterval(() => { setGenSlide((v) => !v) }, 900)
        try {
          const m = await runGen(impTitle || '导入资料', impText)
          saveSource(m.k, { title: impTitle || '导入资料', text: impText.slice(0, 12000) })
          const next = imports.concat([m])
          setImports(next); saveImports(next)
          setSel([m.k]); setAll(false)
          setGenDone(true)
          setImpInfo('完成：已生成 ' + m.cards.length + ' 道题，资料已加入左侧')
        } catch (e) {
          setImpErr('出题失败：' + (e && e.message ? e.message : String(e)))
        } finally {
          window.clearInterval(timer)
          setGenBusy(false)
        }
      }

      function baseName(name) {
        return String(name || '').replace(/\.[^.]+$/, '').slice(0, 24)
      }

      function readFile(file) {
        if (!file) return
        const name = String(file.name || '')
        const m = /^(\d{1,2}-\d{1,2})/.exec(name)
        if (m) setImpTitle(m[1] + ' · ' + baseName(name))
        else setImpTitle(baseName(name))

        if (/\.docx$/i.test(name)) {
          const r = new window.FileReader()
          r.onload = async () => {
            try {
              const txt = await docxToText(r.result)
              setImpText(txt)
              setImpErr('')
              setImpInfo('已读取「' + name + '」（Word），共 ' + txt.length + ' 字')
            } catch (e) {
              setImpErr('读取 Word 失败：' + (e && e.message ? e.message : String(e)))
            }
          }
          r.onerror = () => setImpErr('文件读取失败')
          r.readAsArrayBuffer(file)
          return
        }

        if (/\.pdf$/i.test(name)) {
          setImpText('')
          setImpErr('PDF 暂时读不了。请用 Word 打开后「另存为 .docx」，再拖进来。')
          return
        }

        const r = new window.FileReader()
        r.onload = () => {
          const txt = String(r.result || '')
          setImpText(txt)
          setImpErr('')
          setImpInfo('已读取「' + name + '」，共 ' + txt.length + ' 字')
        }
        r.onerror = () => setImpErr('文件读取失败')
        r.readAsText(file)
      }

      function doImport() {
        let raw = null
        const t = impText.trim()
        if (t.charAt(0) === '{' || t.charAt(0) === '[') {
          try { raw = JSON.parse(t) } catch (e) { setImpErr('这段内容读不出来，检查一下括号和引号是不是少了。'); return }
          if (Array.isArray(raw)) raw = { title: '导入资料', cards: raw }
        } else {
          raw = parseLoose(t)
          if (!raw) {
            setImpErr('这段内容是原始资料，里面还没有题目（读到 ' + t.length + ' 字）。\n下一步：把这段内容发到对话里，让我出题，然后把题目贴回来。')
            return
          }
        }
        if (!raw || !Array.isArray(raw.cards) || !raw.cards.length) { setImpErr('这里没有可用的题目。'); return }
        if (impTitle && !raw.title) raw.title = impTitle
        const m = normalizeImport(raw)
        if (!m.cards.length) { setImpErr('这段内容里没有认出来的题目，检查一下每题是不是都有 A/B/C/D 和「答案：」。'); return }
        const next = imports.concat([m])
        setImports(next); saveImports(next)
        setSel([m.k]); setAll(false)
        setImpOpen(false); setImpText(''); setImpErr('')
      }

      function screenImport() {
        return h('div', { style: CSS.wrap },
          h('div', { style: CSS.kicker }, 'IMPORT'),
          h('div', { style: { fontSize: '24px', fontWeight: 600, letterSpacing: '-.01em', marginBottom: '18px' } },
            '导入资料'),

          h('div', {
            onDragOver: (e) => { e.preventDefault(); setDragOn(true) },
            onDragLeave: () => setDragOn(false),
            onDrop: (e) => {
              e.preventDefault(); setDragOn(false)
              const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]
              readFile(f)
            },
            style: { border: '1.5px dashed ' + (dragOn ? INK : '#d2d2d7'),
                     background: dragOn ? SOFT : '#fff', borderRadius: '12px',
                     padding: '28px 18px', textAlign: 'center', cursor: 'pointer',
                     fontSize: '13.5px', color: INK2, marginBottom: '16px' },
          },
            h('div', { style: { fontSize: '22px', marginBottom: '6px', color: MUTE } }, '↓'),
            h('div', {}, '把 .docx / .srt / .txt / .md 拖到这里'),
            h('label', { style: { color: INK, textDecoration: 'underline', cursor: 'pointer' } },
              '或点这里选择文件',
              h('input', {
                type: 'file', accept: '.txt,.md,.srt,.docx',
                style: { display: 'none' },
                onChange: (e) => readFile(e.target.files && e.target.files[0]),
              }),
            ),
          ),

          h('textarea', {
            value: impText,
            onChange: (e) => setImpText(e.target.value),
            placeholder: '或者直接把内容粘贴到这里…',
            style: { boxSizing: 'border-box', width: '100%', minHeight: '180px', padding: '12px',
                     border: '1px solid ' + LINE, borderRadius: '12px', fontFamily: 'inherit',
                     fontSize: '13px', lineHeight: 1.7, resize: 'none', outline: 'none',
                     color: INK, display: 'block' },
          }),

          impInfo && h('div', { style: { fontSize: '12px', color: '#1d7a3d', marginTop: '10px' } }, impInfo),
          impErr && h('pre', { style: { fontSize: '11.5px', color: '#c0392b', marginTop: '10px', lineHeight: 1.7,
                                        whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'ui-monospace,Menlo,monospace',
                                        background: '#fdf5f4', padding: '10px', borderRadius: '8px' } }, impErr),

          genBusy && h('div', { style: { marginTop: '12px' } },
            h('div', { style: { height: '4px', background: LINE, borderRadius: '99px', overflow: 'hidden' } },
              h('i', { style: { display: 'block', height: '100%', width: '34%', background: INK,
                                borderRadius: '99px',
                                transform: genSlide ? 'translateX(190%)' : 'translateX(0)',
                                transition: 'transform .9s ease-in-out' } })),
            h('div', { style: { fontSize: '11.5px', color: INK2, marginTop: '8px' } }, '正在出题…'),
          ),

          genDone && h('div', { style: { fontSize: '12.5px', color: '#1d7a3d', fontWeight: 600, marginTop: '10px' } },
            '✓ 完成'),

          h('div', { style: { display: 'flex', gap: '8px', marginTop: '16px' } },
            h('button', {
              type: 'button',
              style: { flex: '0 0 auto', height: '42px', padding: '0 16px', borderRadius: '10px',
                       border: '1px solid ' + LINE, background: '#fff', cursor: 'pointer',
                       fontFamily: 'inherit', fontSize: '13px', color: INK2 },
              onClick: () => setScreen('setup'),
            }, '取消'),
            h('button', {
              type: 'button', disabled: genBusy || !impText.trim(),
              style: { flex: 1, height: '42px', borderRadius: '10px', border: 0,
                       background: (genBusy || !impText.trim()) ? '#d2d2d7' : INK, color: '#fff',
                       cursor: (genBusy || !impText.trim()) ? 'not-allowed' : 'pointer',
                       fontFamily: 'inherit', fontSize: '14px' },
              onClick: generate,
            }, genBusy ? '出题中…' : '让 AI 出题'),
          ),
        )
      }

      const menuItem = (label, danger, fn) => h('div', {
        style: { padding: '8px 14px', fontSize: '13px', cursor: 'pointer', borderRadius: '6px',
                 color: danger ? '#c0392b' : INK },
        onMouseEnter: (e) => { e.currentTarget.style.background = SOFT },
        onMouseLeave: (e) => { e.currentTarget.style.background = 'transparent' },
        onClick: () => { const x = ctxMenu.m; setCtxMenu(null); fn(x) },
      }, label)

      const menu = ctxMenu && h('div', {
        style: { position: 'fixed', inset: 0, zIndex: 1200 },
        onClick: () => setCtxMenu(null),
        onContextMenu: (e) => { e.preventDefault(); setCtxMenu(null) },
      },
        h('div', {
          style: { position: 'fixed', left: ctxMenu.x, top: ctxMenu.y, minWidth: '132px',
                   background: '#fff', border: '1px solid ' + LINE, borderRadius: '10px',
                   boxShadow: '0 10px 30px rgba(0,0,0,.14)', padding: '5px' },
          onClick: (e) => e.stopPropagation(),
        },
          (function () {
            const isImp = ctxMenu.m.k.indexOf('imp-') === 0
            const hasSrc = !!loadSources()[ctxMenu.m.k]
            if (isImp) {
              return menuItem(regenKey ? '生成中…' : '重新出题', false, (m) => { if (!regenKey) regenerate(m) })
            }
            if (hasSrc) {
              return menuItem(regenKey ? '生成中…' : '重新出题', false, (m) => { if (!regenKey) regenerate(m) })
            }
            return h('div', {
              style: { padding: '8px 14px', fontSize: '13px', color: MUTE, cursor: 'not-allowed' },
            }, h('div', {}, '重新出题'), h('div', { style: { fontSize: '10.5px', color: MUTE, marginTop: '2px' } }, '内置资料没有原文'))
          })(),
          menuItem('删除这份资料', true, (m) => {
            if (m.k.indexOf('imp-') === 0) {
              const next = imports.filter((x) => x.k !== m.k)
              setImports(next); saveImports(next)
            } else {
              const nx = hidden.concat([m.k])
              setHidden(nx); saveHidden(nx)
            }
            setSel((prev) => {
              const left = prev.filter((x) => x !== m.k)
              return left.length ? left : (allCards()[0] ? [allCards()[0].material] : prev)
            })
          }),
        ),
      )

      return h('div', { style: CSS.root },
        left,
        h('div', { style: CSS.right },
          screen === 'setup' ? setupView : screen === 'import' ? screenImport() : screen === 'quiz' ? quizView : resultView,
        ),
        menu,
      )
    }

    return {
      inject: ['slots', 'remote', 'remote.commands', 'sessions'],
      apply(ctx) {
        CTX = ctx
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'review', order: 30, label: '复习',
        }, function ReviewIcon() {
          return h('svg', {
            viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, fill: 'none',
            stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
          },
            h('circle', { cx: 8, cy: 7, r: 4.2 }),
            h('path', { d: 'M8 2.6v1.6M8 9.8v1.6M3.6 7h1.6M10.8 7h1.6' }),
            h('path', { d: 'M5.2 13.2l5.6-1.8' }),
          )
        }))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'review',
        }, Panel))
      },
    }
  },
})

```

## 7. 卡片数据结构（真实样例）

```json
[
  {
    "id": "k01",
    "concept": "笔记的价值",
    "q": "为什么说「笔记是写给未来的自己的」？",
    "a": "课堂知识当天就会忘，真正决定以后能不能上手的，是当时记得够不够真。",
    "hint": "想想你一周后回看这页时的处境。",
    "src": "11-24 上午 00:00",
    "quote": "你这会儿潦草几个字儿，坑的是未来。",
    "rel": "core",
    "material": "11-24",
    "mode": "mcq",
    "options": [
      "知识当天就忘，能不能上手看当时记得真不真",
      "笔记是写给老师看的，方便交作业",
      "字写得好看，以后翻起来心情好",
      "笔记写完就等于记住了，不用回看"
    ],
    "correct": 0
  },
  {
    "id": "k02",
    "concept": "提案 vs 执行方案",
    "q": "老师为什么反对「先把 Bot 搭出来」？",
    "a": "提案是方案开始之前先提出方案，可能被否；被否了，搭的东西全白费。",
    "hint": "顺序问题，不是能力问题。",
    "src": "11-24 上午 05:50",
    "quote": "提案是在一个方案开始之前，先提出一个方案。",
    "rel": "core",
    "material": "11-24",
    "options": [
      "先写方案再动手，因为提案可能被否",
      "先搭 Bot 再写方案，边做边改",
      "提案和方案是同一件事",
      "方案由老师定，学生只执行"
    ],
    "correct": 0,
    "mode": "mcq"
  }
]
```

| 字段 | 含义 |
|---|---|
| `id` | 唯一 id |
| `material` | 归属资料（`11-23`/`11-24`/`11-25`/`imp-xxx`） |
| `concept` | 知识点 |
| `q` | 题干 |
| `options` | 4 个选项 |
| `correct` | 正确项下标 |
| `a` | 标准答案 |
| `hint` | 提示（默认折叠） |
| `src` | 出处 |
| `quote` | 原文原话 |

## 8. 浏览器本地存储

| key | 内容 |
|---|---|
| `dsh-review-panel-v1` | 每张卡的 SM-2 状态 `{ease, reps, interval, due, seen, lastQ}` |
| `dsh-review-materials-v1` | 用户导入的资料（含题目数组） |
| `dsh-review-sources-v1` | 导入资料原文（供「重新出题」） |
| `dsh-review-hidden-v1` | 被删除（隐藏）的资料 key 列表 |
| `dsh-review-feedback-v1` | 每题评价 `{v:'good'|'bad', reasons:[], at}` |
| `dsh-review-last-agent` | 上次可用的 agentId |

## 9. 设计决策与踩坑记录（NOTES.md 原文）

### 复习插件 · 改版笔记（灵感来自 Gemini Notebook）

> 状态：**仅记录，未实施**。等确认后再动代码。

#### 一、出题前：加一个「设置」界面

参考 NotebookLM 生成测验前的配置页。

| 配置项 | 选项 | 说明 |
|---|---|---|
| **题量** | 更少 / 标准 / 更多 | 对应 `limit` |
| **难度** | 低 / 中 / 高 | 见下表 |
| **题型** | 单选 / 多选 / 填空 / 简答 | 多选，允许组合 |
| **语言** | 中文（简体）等 | 预留 |
| **来源** | 选哪份资料 | 预留 |

##### 难度 ↔ 题型 的对应（用户试用后的判断）

| 难度 | 题型 | 为什么 |
|---|---|---|
| **低** | 单选题 | **ABCD 本身就是回忆线索**，是"再认"，比"回忆"容易 |
| **中** | 多选题 + 填空题 | 需要自己组织，不能靠排除 |
| **高** | 填空题 + 简答题 | 完全靠主动回忆 |

> 认知科学里的 **recognition（再认）vs recall（回忆）**：
> 给选项 = 再认，不给 = 回忆。难度分级本质上是在这两者之间调档。

**注意**：难度和题型是**两套控件**，但会打架（选了"低"又选"简答"）。
要么难度自动锁定题型，要么允许用户自由组合、由难度只影响出题的生僻程度。

#### 二、答题中：每道题下方加「提示」按钮

- 点一下，给一句**方向性提示**，不直接给答案
- 卡片数据结构要加 `hint` 字段
- 用了提示要不要影响排期？**建议不影响**，只记录（见第四节）

#### 三、判卷：不打分，二元判定 + 补充

现在的实现是模型给 0–5 分。用户反馈：

- **不需要打分**，只要**大体符合正确答案**就算对
- 模型要**根据资料补充**用户漏掉的点
- **补充这一步不增加也不减少权重**

##### 落到实现上

| 项 | 现在的做法 | 改成 |
|---|---|---|
| 判定 | 模型打 0–5 分 | **二元：对 / 错** |
| 输出 | 分数 + 标准答案 | **对/错 + 补充遗漏点** |
| 排期 | 按分数调 ease | **对 → q=4；错 → q=1** |

**要提前想清楚的一个副作用**：
SM-2 的 ease 调整依赖 q 的细粒度，改成二元后，ease 的变化会变粗糙。
可以补偿：内部仍记 `q`（对=4、部分对=3、错=1），但**只有对/错影响排期**，3 分不参与计算。

#### 四、反馈：优质 / 劣质内容

参考 NotebookLM：内容可以评"优质/劣质"，点"劣质"弹出原因选项：

```
内容令人反感/不安全    不相关    编造的回答
答非所问              部分错误   其他
```

##### 和我们已有的三个动作合并

| 用户想说的 | 落到哪个字段 |
|---|---|
| 这题不重要 | `weight = 0.4`（进反向抽检） |
| 这题不该出现 | `status = excluded` |
| **这题出错了** | `status = excluded` + `flag = bad` |
| **劣质原因** | 新增 `reason` 字段（不相关/编造/答非所问/部分错误） |

**这一块可以做成一个统一的「反馈」入口**，比散落三个按钮好。

#### 五、待定的问题（实施前要定）

1. 难度和题型：**联动锁定**，还是**自由组合**？
2. 用了提示的题，算不算"答对"？建议算，但记录 `used_hint = true`。
3. 二元判定后，周测错题的 ×1.5 权重还留不留？建议留。
4. 设置界面放在哪：**点「复习」进面板时先出设置**，还是**面板里一个「开始」按钮再出设置**？

#### 六、不动的部分

以下已验证可用，改版时保留：

- SM-2 排期 + 权重 + 概念冷却
- trivia 级题目默认不推
- 题目必带 `source` + `quote`（出处是免人工审核的前提）
- 侧边栏入口位置与样式

---

### 已确认的方案（v2）

#### 1. 难度 × 题型：彻底分开

| 维度 | 管什么 | 取值 |
|---|---|---|
| **难度** | 考多深（认知层级） | 低＝记忆/识别；中＝理解/区别；高＝应用/迁移 |
| **题型** | 怎么答 | 单选 / 多选 / 填空 / 简答 |

**默认配比（不锁死，用户可改）**：

| 难度 | 单选 | 多选 | 填空 | 简答 |
|---|---|---|---|---|
| 低 | 70% | 20% | 10% | 0 |
| 中 | 20% | 30% | 30% | 20% |
| 高 | 0 | 10% | 45% | 45% |

**自由组合时的降级/升级规则**：题型决定形式，难度决定深度。
- 低 + 简答 → 问「用自己的话解释」，不要求应用
- 高 + 单选 → 选项做成同义干扰

**新卡第一次测**：提示「这张卡是第一次，建议先用低难度」，**不强制**。

#### 2. 提示记一笔 + 1–5 分映射

history 每条记：`used_hint`、`verdict`、`q`；卡片累计 `hint_streak`。

| 情况 | q | 通过 | ease |
|---|---|---|---|
| 没用提示，答对 | 5 | ✅ | +0.10 |
| 用了提示，答对 | 3 | ✅ | −0.14 |
| 答错 | 1 | ❌ | −0.54 |

**保险丝**：连续 2 次用提示答对 → 强制间隔回 1 天。

**模型补充遗漏点**：只出文字，不进 q 计算。

#### 3. 周测错题：固定回归序列（替代 ×1.5）

**排期**（不用乘法）：

| 步骤 | 再问时间 |
|---|---|
| 当日重练 | 当天 |
| 第 2 步 | 次日 |
| 第 3 步 | 第 4 天 |
| 三次全过 | 回归正常 SM-2；失败退回第一步 |

**权重**：×1.5 → **×1.2（上限 1.5）**，用途改为周测组卷的抽题优先级。

**周测组卷 20 题**：本周新知识点 12 + 往期周测错题（未复原）5 + 综合应用题 3。

#### 4. 仍待定

**设置界面放在哪里** —— 需再试用几款产品后决定。当前先用对话里问的方式过渡。

---

### 需求追加（2026-11-26 晚）

1. **取消简答题** —— 知识点以巩固记忆为主，全部改选择题。现有 23 张简答卡需补干扰项转为选择题。
2. **形态改为嵌入主面板**（不用弹窗）—— 左侧题库（按资料分组、可多选），右侧答题区，整页两栏。
3. **新增「综合考试」** —— 跨多个资料的题库混合抽题，不限于单份资料。

---

### 工作约定（重要，别忘）

#### 1. 不说"刷新"，直接说"重启"
- 何照宁的 DSH **无法刷新页面**（之前做别的插件时也遇到过）。
- 任何改动要生效，直接告诉他：**Cmd+Q 完全退出，再重新打开**。
- 不要再让他"刷新试试"。

#### 2. Host 改动必须重启才生效
- `index.js`（Host 半）跑在 Node 进程里：**装插件不会热更新它**，必须重启 DSH。
- `client.js`（前端半）可以热更新，但因为页面刷不了，**一样要重启**。
- 结论：**改完一律重启**。

#### 3. 判断新旧代码有没有生效
- 让界面显示版本标记或带特征文案（如错误信息里带 A/B/C 分支），
- 看到旧的文案 = 旧代码在跑，先想到"没重启"，不要急着改逻辑。

#### 4. 「鼠标晃一下会放大」不是 bug
- 那是 macOS 的「摇动鼠标指针以定位」（系统设置 → 辅助功能 → 指针控制）。
- 我在插件里白查了两轮（删 backdrop-filter、改 cursor、去 tabIndex），**下次先让用户在桌面晃一下验证**。

#### 5. 样式残留的可靠解法
- React 里切换选中态时，**给元素 key 拼上状态**（`key={idx + '|' + picked}`）强制重挂载，比只改 style 更保险。
- 选中态**不要只靠边框**表达，用底色更不容易出视觉误会。


## 10. README.md 原文

### 复习 · Review

把每天的学习资料，变成第二天会来找你的题。

装上它，DSH 左侧多一行「复习」。点开就是一个题库：选资料、选难度、选数量，开始考试。
答对了间隔拉长，答错了重来；用提示答对算对，但下次会来得早一点。

#### 安装

把整个 `dsh-review` 目录放到任意位置，然后在 DSH 里执行：

```
plugin_manager install_bundle  file:/绝对路径/dsh-review
```

装完 **完全退出 DSH 再打开**（Host 部分要重启才生效）。

#### 使用

1. 左侧点「复习」
2. 选资料（可多选；「综合考试」= 全部资料混抽）
3. 选难度和题量
4. 点「开始考试」
5. 答题 → 提交 → 看标准答案和原话出处 → 下一题

进度存在这台浏览器里，换设备不会同步。

#### 内置题库

43 道选择题，来自 11-23 / 11-24 / 11-25 三天的课程：

| 资料 | 题数 |
|---|---|
| 11-23 人工智能发展史 | 6 |
| 11-24 提案与 Bot 矩阵 | 21 |
| 11-25 Transformer 与训练 | 16 |

每道题都带：知识点、提示、标准答案、原话出处。

#### 机制

- **SM-2 排期**：答对间隔 × ease 拉长，答错回到 1 天
- **提示折叠**：默认收起，点开才看到
- **加权**：权重可以压低某道题的出现频率
- **进度本地存储**：换浏览器清零

#### 已知限制

- **导入资料（拖文件自动出题）还在开发中**，当前版本未开放
- 题库是打包在插件里的，更新题库需要重新打包
- 只支持选择题

#### 开发

- `index.js` — Host 半：工具 `review_quiz`、命令 `review-gen`
- `client.js` — 前端半：主面板 UI，把题库内嵌成常量
- `NOTES.md` — 设计决策与待办


## 11. 已知问题（重构优先解决）

- **子代理返回格式不稳定**：`correct` 有时是字母 `"A"`、有时是数字，格式不符的题被校验丢弃。
- **生成失败会清空旧题**：已加保护，但整体缺少事务性。
- **没有空状态**：首次安装即显示 43 道内置题，而产品本意是用户自己上传资料。
- **题库静态打包**：更新题库要重新打包插件。
- **无导出/导入**：进度与题库都在浏览器本地，换设备全丢。
- **只支持选择题**：简答题需模型判卷，离线做不了。
- **出题无并发控制**：误点会重复生成（按钮已禁用，但无队列）。

## 12. 重构可讨论的方向

- 题库从「打包进 JS」改为「可导入导出的 JSON」
- 出题链路的错误处理、重试与进度反馈
- 首次使用的空状态引导
- 数据导出/导入（换设备迁移）
- 是否引入构建步骤（TypeScript + 打包）
