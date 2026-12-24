export const name = 'dsh-review'
export const inject = ['commands', 'agents', 'subagents']

function buildPrompt(title, text) {
  const n = Math.max(8, Math.min(16, Math.round(text.length / 700)))
  return [
    '读下面的课程资料，产出 ' + n + ' 道复习题条目。',
    '只输出一个 JSON 数组，不要任何解释文字，不要使用代码块，不要调用任何工具。',
    '每个元素字段：',
    '  "concept": 尽量沿用资料原本的词或短语命名（4-10 字），少造生僻新词',
    '  "conceptExplain": 用大白话解释这个词或概念到底指什么（1-2 句话，帮学生和课堂记忆对上号）',
    '  "q": 选择题题干：紧扣资料讲到的具体内容，不要用抽象理念硬套无关的实操细节',
    '  "options": 4 个选项，每个不超过 24 字',
    '  "correct": 正确选项下标（0-3）',
    '  "a": 完整标准答案：紧扣资料中的定义、逻辑链条或结论',
    '  "hint": 一句方向性提示，不直接透露答案',
    '  "src": 资料里对应的日期、章节或时间点（没有就写资料标题）',
    '  "quote": 资料原文里最贴近该内容的一句原话',
    '  "feynmanQuestion": 用大白话向新手发问的一句话（1-2 句）',
    '  "feynmanTemplate": 约 80-120 字的大白话讲透参考模板',
    '  "interviewQuestion": 结合该知识点的面试或实操提问，问的必须是「遇到这个情况你会怎么做」',
    '  "opening": 用资料里的判断正面回答这个问题（1-2 句，禁止「先明确业务目标与边界」这类空话）',
    '  "bodyPoints": [',
    '    "【思路拆解】遇到这类问题先从哪几个维度分析判断（20-50 字；若资料未覆盖，写：资料未覆盖，需补充：……）",',
    '    "【结合课堂】资料里的相关观点或经验（20-50 字，不要复述原句）",',
    '    "【落地要点】实际回答或决策时最关键的取舍或行动（20-50 字）"',
    '  ]',
    '  "closing": 一句话收束，落在资料给出的做法或结论上',
    '  "pitfall": 最容易犯的 1 个具体偏差，不要用「不够深入」这类空话',
    '规则：严格尊重资料事实，不编造资料里没有的课堂细节；资料确实答不了时，只在第一条 bodyPoints 里写「资料未覆盖，需补充：……」，不要硬凑；bodyPoints 必须正面回答 interviewQuestion 所问。',
    '',
    '资料标题：' + title,
    '资料正文：',
    text,
  ].join('\n')
}

function buildChatSystem(payload) {
  const p = payload && typeof payload === 'object' ? payload : {}
  const c = p.card && typeof p.card === 'object' ? p.card : {}
  const mode = p.mode === 'interview' || p.mode === 'feynman' ? p.mode : 'mcq'
  const modeName = mode === 'interview' ? '面试框架' : mode === 'feynman' ? '费曼模板' : '选择题卡片'
  const lines = [
    '你是 DeepSeek Harness「复习」面板里的 AI 教练。用户正在练一张复习卡，你可以直接回答他的追问、点评他的草稿，或给出参考答案。',
    '',
    '【当前卡片】',
    '模式：' + modeName,
  ]
  const add = (label, value) => {
    const s = value === undefined || value === null ? '' : String(value).trim()
    if (s) lines.push(label + '：' + s)
  }
  add('知识点', c.concept)
  add('名词解释', c.conceptExplain)
  add('题目', p.question || c.interviewQuestion || c.feynmanQuestion || c.q)
  if (c.q && p.question && String(c.q).trim() !== String(p.question).trim()) add('对应选择题题干', c.q)
  if (Array.isArray(c.options) && c.options.length) {
    lines.push('选项：' + c.options.map((x, i) => String.fromCharCode(65 + i) + '. ' + x).join(' ｜ '))
    const ci = Number(c.correct)
    if (Number.isInteger(ci) && ci >= 0 && ci < c.options.length) lines.push('正确选项：' + String.fromCharCode(65 + ci) + '. ' + c.options[ci])
  }
  add('课程标准答案', c.a)
  add('课堂原话', c.quote)
  add('出处', c.src)
  if (mode === 'interview') {
    add('面试题目', c.interviewQuestion)
    add('已有开头', c.opening)
    if (Array.isArray(c.bodyPoints) && c.bodyPoints.length) {
      lines.push('已有答辩要点：')
      for (const x of c.bodyPoints) lines.push('  - ' + x)
    }
    add('已有收尾', c.closing)
    add('已有常见偏差', c.pitfall)
  }
  if (mode === 'feynman') {
    add('费曼参考模板', c.feynmanTemplate)
    if (Array.isArray(c.checkPoints) && c.checkPoints.length) lines.push('自我对照要点：' + c.checkPoints.join('；'))
  }
  add('提示', c.hint)
  add('用户刚写的草稿', p.draft ? String(p.draft).slice(0, 4000) : '')
  lines.push('')
  lines.push('【回答规则】')
  lines.push('- 用简体中文，直接回答用户最后一句；不寒暄、不铺垫，不说没有信息量的套话。')
  lines.push('- 只把卡片里的资料、课堂原话和标准答案当成课程依据。资料里没有的细节不要编；确实缺依据时直说「资料未覆盖，需补充：…」。')
  if (mode === 'interview') {
    lines.push('- 用户问「怎么答 / 要参考框架」时，必须正面回答所问，按三段组织：【思路拆解】从哪几个维度判断；【结合课堂】资料里的依据；【落地要点】最关键的取舍或行动。不要用「总-分-总」，不要写「先明确业务目标与边界」这类空话。')
    lines.push('- 用户贴草稿或问「哪里有问题」时，先具体指出哪里错、漏了什么，再给改好的关键句或补充要点。不要把整段答案重写成套话。')
  } else {
    lines.push('- 用户问答题思路、某个选项为什么错、概念没懂时，直接解释到他听懂；不要只给结论。')
  }
  lines.push('- 不调用工具，不输出 JSON，不复述这些规则。像面对面辅导一样，可分段，少用套话。')
  return lines.join('\n')
}

export function apply(ctx) {
  // 问 AI：针对当前复习卡直接对话（不走联网搜索，直接调用当前会话的模型）
  ctx.commands.register({
    name: 'review-chat',
    description: '针对当前复习卡和 AI 对话（内部使用）',
    input: { hint: '<JSON: {mode, question, card, draft, messages}>' },
    handler: async ({ agent, rawInput, signal }) => {
      let payload
      try { payload = JSON.parse(String(rawInput || '{}')) } catch (e) { return { kind: 'error', text: '参数不是合法 JSON' } }
      const messages = (Array.isArray(payload.messages) ? payload.messages : [])
        .map((m) => ({
          role: m && m.role === 'assistant' ? 'assistant' : 'user',
          text: String(m && m.text ? m.text : '').trim().slice(0, 4000),
        }))
        .filter((m) => m.text)
      if (!messages.length) return { kind: 'error', text: '缺少对话内容' }

      let llm = null
      try { llm = typeof ctx.get === 'function' ? ctx.get('llm') : null } catch (e) {}
      if (!llm) { try { llm = ctx.llm } catch (e) {} }
      if (!llm) return { kind: 'error', text: '当前环境没有可用的 LLM 服务' }

      let selection = null
      try {
        const cur = agent && agent.model && typeof agent.model.current === 'function' ? agent.model.current() : null
        if (cur && cur.provider && cur.model) selection = cur
      } catch (e) {}
      if (!selection) return { kind: 'error', text: '取不到当前会话的模型' }

      const transcript = messages.slice(-16)
        .map((m) => (m.role === 'assistant' ? 'AI：' : '用户：') + m.text)
        .join('\n\n')
      const userText = '【最近对话】\n' + transcript + '\n\n请接着回复用户最后一句。'

      const controller = new AbortController()
      const onAbort = () => controller.abort(signal && signal.reason)
      if (signal) {
        if (signal.aborted) return { kind: 'error', text: '已取消' }
        signal.addEventListener('abort', onAbort, { once: true })
      }

      let out = ''
      let failed = ''
      try {
        const config = { provider: selection.provider, model: selection.model, maxTokens: 1600 }
        if (selection.reasoningEffort) config.reasoningEffort = selection.reasoningEffort
        const call = await llm.prepareCall(config, controller.signal)
        const options = {
          ...call.config,
          system: buildChatSystem(payload),
          messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
          signal: controller.signal,
        }
        try { if (agent.session && agent.session.id) options.sessionId = agent.session.id } catch (e) {}
        for await (const chunk of call.stream(options)) {
          if (chunk && chunk.type === 'text-delta') out += chunk.text || ''
          else if (chunk && chunk.type === 'finish' && chunk.reason && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
            failed = (chunk.reason.failure && chunk.reason.failure.message) || '模型调用失败'
          }
        }
      } catch (e) {
        failed = (e && e.message) ? e.message : String(e)
      } finally {
        if (signal) signal.removeEventListener('abort', onAbort)
      }
      const text = out.trim()
      if (!text) return { kind: 'error', text: 'AI 没有返回内容' + (failed ? '：' + failed : '') }
      return { kind: 'success', text }
    },
  })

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
}
