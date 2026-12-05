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

export function apply(ctx) {
  // 联网核实：资料里没有答案时，让子代理搜索并给出行业共识
  ctx.commands.register({
    name: 'review-research',
    description: '联网核实一个面试问题（内部使用）',
    input: { hint: '<JSON: {question, context}>' },
    handler: async ({ agent, rawInput }) => {
      let q = ''
      let ctxText = ''
      try {
        const p = JSON.parse(String(rawInput || '{}'))
        q = String(p.question || '')
        ctxText = String(p.context || '').slice(0, 800)
      } catch (e) {
        return { kind: 'error', text: '参数不是合法 JSON' }
      }
      if (!q) return { kind: 'error', text: '缺少 question' }

      let agentOptions
      try {
        const cur = agent && agent.model && typeof agent.model.current === 'function' ? agent.model.current() : null
        if (cur && cur.provider && cur.model) {
          agentOptions = { provider: cur.provider, model: cur.model }
          if (cur.reasoningEffort) agentOptions.reasoningEffort = cur.reasoningEffort
        }
      } catch (e) {}

      const prompt = [
        '第一步：想清楚这个问题到底在问什么。',
        '把提问改写成 1-2 个「可以直接拿去搜索的关键词组合」：去掉「我」「我们」「你」「你会怎么」这类人称和口语，保留领域词和核心动作。',
        '例如「模型迭代很快，你怎么保证自己的知识不过期？」→ 「AI 从业者 知识更新 学习机制」「知识半衰期 应对方法」。',
        '',
        '第二步：用这些关键词调用 web_search，至少调用一次；如果结果不相关，换一组词再搜。',
        '',
        '第三步：只输出一个 JSON 对象，不要任何解释文字：',
        '{"query":"你实际用的搜索关键词","consensus":["要点1","要点2","要点3"],"sources":[{"title":"标题","url":"https://...","point":"这条来源支持哪个要点"}]}',
        '',
        '要求：',
        '1. consensus 给 3-5 条，每条一句话，直接回答这个问题，不要复述问题本身，也不要写「要持续学习」这种空话。',
        '2. sources 只放搜索结果里真实出现过的链接，绝对不要编造 URL。',
        '3. 每条 source 尽量用 point 对应一条 consensus。',
        '',
        '问题：' + q,
        ctxText ? ('课程资料里的相关内容（可能不足）：' + ctxText) : '',
      ].filter(Boolean).join('\n')

      let act
      try {
        act = await ctx.subagents.startActivation({
          provider: 'spawn',
          label: 'review-research',
          prompt: [{ type: 'text', text: prompt }],
          parent: agent,
          delivery: 'caller',
          signal: new AbortController().signal,
          ...(agentOptions ? { agentOptions } : {}),
        })
      } catch (e) {
        return { kind: 'error', text: '启动子代理失败：' + (e && e.message ? e.message : String(e)) }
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
          if (!out) out = (r.text || '')
        }
        return { kind: 'success', text: String(out || '') }
      } catch (e) {
        return { kind: 'error', text: '联网核实失败：' + (e && e.message ? e.message : String(e)) }
      } finally {
        try { await act.dispose() } catch (e) {}
      }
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
