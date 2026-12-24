window.__ModuleLoader__.load({
  id: 'dsh-review',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useRef } = React

    /* ================= 内置示例题库 ================= */
    const EMBEDDED = [
      {
        id: 'k01',
        concept: '笔记的价值',
        conceptExplain: '就是记笔记不能只图当时省事随便写几个字，而要写清楚前因后果，让几天后的自己依然看得懂、用得上。',
        q: '为什么说「笔记是写给未来的自己的」？',
        a: '课堂知识当天就会忘，真正决定以后能不能上手的，是当时记得够不够真。',
        hint: '想想你一周后回看这页时的处境。',
        src: '11-24 上午 00:00 · 提案与 Bot 矩阵',
        quote: '你这会儿潦草几个字儿，坑的是未来。',
        rel: 'core',
        material: '11-24',
        mode: 'mcq',
        options: [
          '知识当天就忘，能不能上手看当时记得真不真',
          '笔记是写给老师看的，方便交作业',
          '字写得好看，以后翻起来心情好',
          '笔记写完就等于记住了，不用回看',
        ],
        correct: 0,
      },
      {
        id: 'k02',
        concept: '提案 vs 执行方案',
        conceptExplain: '在正式花时间写详细方案或动手搭工具之前，先用简短的话把核心想法和方向拿去对齐确认，避免方向错了白忙活。',
        q: '老师为什么反对「先把 Bot 搭出来」？',
        a: '提案是方案开始之前先提出方案，可能被否；被否了，搭的东西全白费。',
        hint: '顺序问题，不是能力问题。',
        src: '11-24 上午 05:50 · 提案与 Bot 矩阵',
        quote: '提案是在一个方案开始之前，先提出一个方案。',
        rel: 'core',
        material: '11-24',
        mode: 'mcq',
        options: [
          '先写方案再动手，因为提案可能被否',
          '先搭 Bot 再写方案，边做边改',
          '提案和方案是同一件事',
          '方案由老师定，学生只执行',
        ],
        correct: 0,
      },
    ]

    const MATERIALS = [
      { k: '11-23', n: '11-23', d: '人工智能发展史' },
      { k: '11-24', n: '11-24', d: '提案与 Bot 矩阵' },
      { k: '11-25', n: '11-25', d: 'Transformer 与训练' },
    ]

    const IMPORTS_KEY = 'dsh-review-materials-v1'
    const SRC_KEY = 'dsh-review-sources-v1'
    const HIDE_KEY = 'dsh-review-hidden-v1'
    const SKIP_KEY = 'dsh-review-irrelevant-v1'
    const CHAT_KEY = 'dsh-review-chat-v1'
    const LS = 'dsh-review-panel-v1'

    const readJson = (key, fallback) => {
      try {
        const raw = window.localStorage.getItem(key)
        return raw ? JSON.parse(raw) : fallback
      } catch (e) {
        return fallback
      }
    }

    const writeJson = (key, val) => {
      try { window.localStorage.setItem(key, JSON.stringify(val)) } catch (e) {}
    }

    const loadImports = () => readJson(IMPORTS_KEY, [])
    const saveImports = (v) => writeJson(IMPORTS_KEY, v)
    const loadSources = () => readJson(SRC_KEY, {})
    const saveSource = (k, v) => {
      const all = loadSources()
      all[k] = v
      writeJson(SRC_KEY, all)
    }
    const loadHidden = () => readJson(HIDE_KEY, [])
    const saveHidden = (v) => writeJson(HIDE_KEY, v)
    const loadSkipped = () => readJson(SKIP_KEY, [])
    const loadChat = () => readJson(CHAT_KEY, {})
    const saveChatAll = (v) => writeJson(CHAT_KEY, v)
    const saveSkipped = (v) => writeJson(SKIP_KEY, v)

    const store = (() => {
      let mem = readJson(LS, {})
      return {
        get() { return mem },
        set(v) { mem = v; writeJson(LS, v) },
        clear() { mem = {}; writeJson(LS, {}) },
      }
    })()

    const todayStr = () => new Date().toISOString().slice(0, 10)
    const shift = (n) => {
      const d = new Date()
      d.setDate(d.getDate() + n)
      return d.toISOString().slice(0, 10)
    }

    function cardState(id) {
      const all = store.get()
      if (!all[id]) all[id] = { ease: 2.5, reps: 0, interval: 0, due: todayStr(), seen: 0 }
      return all[id]
    }

    function grade(id, ok, usedHint) {
      const all = store.get()
      const s = { ...(all[id] || { ease: 2.5, reps: 0, interval: 0, due: todayStr() }) }
      const q = ok ? (usedHint ? 3 : 5) : 1
      if (!ok) {
        s.reps = 0
        s.interval = 1
      } else {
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

    /* ---------- 构造「课程归属 + 课堂原定义 + 大白话解释」锚点信息 ---------- */
    function buildAnchorInfo(item, matName) {
      const concept = item.concept || '核心知识点'
      const baseAnswer = item.a || (item.options && item.options[item.correct]) || ''
      const courseLabel = [matName, item.src].filter(Boolean).join(' · ') || '当前导入资料'
      const originalDef = item.quote
        ? ('课堂原话：「' + item.quote + '」' + (baseAnswer ? '（对应要点：' + baseAnswer + '）' : ''))
        : (baseAnswer || '请对照课程资料中的相关段落理解。')
      const plainExplain = item.conceptExplain || (
        baseAnswer
          ? ('通俗来说，这里提到的「' + concept + '」指的就是：' + baseAnswer)
          : ('这里用「' + concept + '」概括了课程中对应的判断方法或核心概念。')
      )
      return {
        concept,
        courseLabel,
        originalDef,
        plainExplain,
      }
    }

    function buildFeynmanView(item, matName) {
      const anchor = buildAnchorInfo(item, matName)
      const baseAnswer = item.a || (item.options && item.options[item.correct]) || '结合课堂核心逻辑进行通俗解释。'
      return {
        anchor,
        question: item.feynmanQuestion || ('如果向一个刚入门的新人解释「' + anchor.concept + '」，你会怎么用大白话说明？'),
        template: item.feynmanTemplate || (
          '先说清楚「' + anchor.concept + '」到底解决什么问题：' + baseAnswer +
          (item.quote ? ' 课上提到一句关键话：「' + item.quote + '」。' : '')
        ),
        checkPoints: item.checkPoints || [
          '是否用日常语言说清核心作用，没有堆砌黑话',
          '是否点出了关键前提或常见误区',
        ],
      }
    }

    function buildInterviewView(item, matName) {
      const anchor = buildAnchorInfo(item, matName)
      return {
        anchor,
        question: item.interviewQuestion || (
          '结合「' + anchor.concept + '」这一块内容，如果面试官问你：在实际业务里遇到类似问题，你会怎么思考并推进落地？'
        ),
        summary: item.opening || '',
        points: Array.isArray(item.bodyPoints) && item.bodyPoints.length ? item.bodyPoints : [],
        closing: item.closing || '',
        pitfall: item.pitfall || '',
      }
    }

    /* ---------- DOCX 解析 ---------- */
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

    function matchBracket(t, start) {
      let depth = 0, instr = false, esc = false
      for (let i = start; i < t.length; i++) {
        const ch = t[i]
        if (instr) {
          if (esc) esc = false
          else if (ch === '\\') esc = true
          else if (ch === '"') instr = false
        } else {
          if (ch === '"') instr = true
          else if (ch === '[') depth += 1
          else if (ch === ']') {
            depth -= 1
            if (depth === 0) return i
          }
        }
      }
      return -1
    }

    function isCardArray(v) {
      return Array.isArray(v) && v.length > 0 &&
        v.every((x) => x && typeof x === 'object' && !Array.isArray(x))
    }

    function extractArray(raw) {
      const t = String(raw || '').replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
      if (!t) return null
      // 1) 整段就是一个数组
      try {
        const v = JSON.parse(t)
        if (isCardArray(v)) return v
        if (v && isCardArray(v.cards)) return v.cards
      } catch (e) {}
      // 2) 扫每一个 '['，取第一个「元素全是对象」的数组
      let start = t.indexOf('[')
      let guard = 0
      while (start !== -1 && guard < 60) {
        guard += 1
        const end = matchBracket(t, start)
        if (end > start) {
          try {
            const v = JSON.parse(t.slice(start, end + 1))
            if (isCardArray(v)) return v
          } catch (e) {}
        }
        start = t.indexOf('[', start + 1)
      }
      return null
    }

    function toIndex(v) {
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
      const n = mm ? mm[1] : title.slice(0, 12)
      const d = mm && mm[2] ? mm[2] : '导入资料'
      const cards = (raw.cards || []).map((c, i) => {
        const options = (c.options || c.choices || []).map(String)
        return {
          id: k + '-' + i,
          material: k,
          concept: String(c.concept || '核心知识点'),
          conceptExplain: c.conceptExplain ? String(c.conceptExplain) : '',
          q: String(c.q || c.question || c.stem || ''),
          options,
          correct: toIndex(c.correct !== undefined ? c.correct : (c.correctIndex !== undefined ? c.correctIndex : c.answer_index)),
          a: String(c.a || c.answerText || (typeof c.answer === 'string' && c.answer.length > 1 ? c.answer : '')),
          hint: String(c.hint || ''),
          src: String(c.src || c.source || ''),
          quote: String(c.quote || ''),
          feynmanQuestion: c.feynmanQuestion ? String(c.feynmanQuestion) : '',
          feynmanTemplate: c.feynmanTemplate ? String(c.feynmanTemplate) : '',
          checkPoints: Array.isArray(c.checkPoints) ? c.checkPoints.map(String) : null,
          interviewQuestion: c.interviewQuestion ? String(c.interviewQuestion) : '',
          opening: c.opening ? String(c.opening) : '',
          bodyPoints: Array.isArray(c.bodyPoints) ? c.bodyPoints.map(String) : null,
          closing: c.closing ? String(c.closing) : '',
          pitfall: c.pitfall ? String(c.pitfall) : '',
        }
      }).filter((c) => c.q && c.options.length >= 2 && c.correct >= 0 && c.correct < c.options.length)
      return { k, n, d, cards }
    }

    let CTX = null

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

    /* ================= 视觉与大字号样式 ================= */
    const INK = '#1d1d1f'
    const INK2 = '#4a4a52'
    const MUTE = '#767680'
    const LINE = '#e5e5ea'
    const SOFT = '#f5f5f7'

    const CSS = {
      root: {
        display: 'flex',
        height: '100%',
        minHeight: 0,
        background: '#ffffff',
        color: INK,
        fontFamily: 'inherit',
        fontSize: '15px',
        lineHeight: 1.65,
      },
      left: {
        width: '272px',
        flex: '0 0 auto',
        borderRight: '1px solid ' + LINE,
        background: '#fcfcfd',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      },
      leftTop: {
        padding: '48px 18px 12px',
      },
      brand: {
        fontSize: '17px',
        fontWeight: 600,
        color: INK,
        letterSpacing: '-0.01em',
      },
      leftSub: {
        fontSize: '13px',
        color: MUTE,
        marginTop: '4px',
      },
      leftSection: {
        padding: '10px 18px 6px',
        fontSize: '12.5px',
        fontWeight: 600,
        color: MUTE,
      },
      modeList: {
        padding: '0 12px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      },
      modeCard: {
        textAlign: 'left',
        padding: '10px 12px',
        borderRadius: '10px',
        border: '1px solid ' + LINE,
        background: '#ffffff',
        color: INK,
        cursor: 'pointer',
        fontFamily: 'inherit',
      },
      modeCardOn: {
        background: INK,
        borderColor: INK,
        color: '#ffffff',
      },
      modeTitle: {
        fontSize: '14px',
        fontWeight: 600,
      },
      modeDesc: {
        fontSize: '12.5px',
        marginTop: '2px',
        opacity: 0.78,
      },
      leftBot: {
        borderTop: '1px solid ' + LINE,
        padding: '14px 16px 18px',
        background: '#fcfcfd',
      },
      row: {
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        padding: '10px 11px',
        borderRadius: '9px',
        cursor: 'pointer',
        marginBottom: '6px',
        border: '1px solid transparent',
      },
      rowOn: {
        background: '#ffffff',
        borderColor: '#d1d1d6',
        boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
      },
      rowName: {
        fontSize: '14px',
        fontWeight: 500,
        color: INK,
      },
      rowSub: {
        fontSize: '12.5px',
        color: MUTE,
        marginTop: '2px',
      },
      cnt: {
        marginLeft: 'auto',
        fontSize: '12.5px',
        color: MUTE,
        flexShrink: 0,
      },
      label: {
        fontSize: '13px',
        fontWeight: 500,
        color: INK2,
        marginBottom: '8px',
      },
      chips: {
        display: 'flex',
        gap: '8px',
        flexWrap: 'wrap',
        marginBottom: '14px',
      },
      chip: {
        padding: '7px 13px',
        borderRadius: '999px',
        border: '1px solid ' + LINE,
        background: '#ffffff',
        fontSize: '13px',
        cursor: 'pointer',
        fontFamily: 'inherit',
        color: INK,
      },
      chipOn: {
        background: INK,
        borderColor: INK,
        color: '#ffffff',
        fontWeight: 500,
      },
      startBtn: {
        width: '100%',
        height: '44px',
        borderRadius: '11px',
        border: 0,
        cursor: 'pointer',
        background: INK,
        color: '#ffffff',
        fontSize: '15px',
        fontWeight: 600,
        fontFamily: 'inherit',
      },
      startDim: {
        background: '#d2d2d7',
        cursor: 'not-allowed',
      },
      right: {
        flex: 1,
        minWidth: 0,
        overflowY: 'auto',
        padding: '40px 44px 64px',
      },
      wrap: {
        maxWidth: '680px',
        margin: '0 auto',
      },
      topBar: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        marginBottom: '14px',
        flexWrap: 'wrap',
      },
      kicker: {
        fontSize: '13px',
        fontWeight: 500,
        color: MUTE,
      },
      skipBtn: {
        padding: '5px 11px',
        borderRadius: '8px',
        border: '1px solid ' + LINE,
        background: '#ffffff',
        color: INK2,
        fontSize: '12.5px',
        cursor: 'pointer',
        fontFamily: 'inherit',
      },
      bar: {
        height: '4px',
        background: SOFT,
        borderRadius: '99px',
        overflow: 'hidden',
        marginBottom: '22px',
      },
      barIn: {
        display: 'block',
        height: '100%',
        background: INK,
        transition: 'width .25s ease',
      },
      courseBadge: {
        display: 'inline-block',
        padding: '4px 10px',
        borderRadius: '6px',
        background: SOFT,
        color: INK2,
        fontSize: '13px',
        fontWeight: 500,
        marginBottom: '12px',
      },
      q: {
        fontSize: '22px',
        fontWeight: 600,
        lineHeight: 1.5,
        color: INK,
        marginBottom: '14px',
      },
      anchorToggle: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 12px',
        borderRadius: '8px',
        border: '1px solid ' + LINE,
        background: '#fcfcfd',
        color: INK2,
        fontSize: '13px',
        cursor: 'pointer',
        fontFamily: 'inherit',
        marginBottom: '16px',
      },
      anchorBox: {
        padding: '14px 16px',
        borderRadius: '10px',
        background: '#f8f9fb',
        border: '1px solid ' + LINE,
        marginBottom: '18px',
      },
      opt: {
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '15px 18px',
        marginBottom: '10px',
        border: '1.5px solid ' + LINE,
        borderRadius: '12px',
        background: '#ffffff',
        color: INK,
        fontSize: '15px',
        cursor: 'pointer',
        fontFamily: 'inherit',
        lineHeight: 1.6,
      },
      optOn: {
        background: '#eef1f6',
        borderColor: INK,
        fontWeight: 600,
      },
      optRight: {
        borderColor: '#1d7a3d',
        background: '#f3faf5',
      },
      optWrong: {
        borderColor: '#c0392b',
        background: '#fdf5f4',
      },
      draftBox: {
        boxSizing: 'border-box',
        width: '100%',
        minHeight: '136px',
        padding: '14px 16px',
        borderRadius: '12px',
        border: '1px solid #d1d1d6',
        background: '#fcfcfd',
        color: INK,
        fontSize: '15px',
        lineHeight: 1.7,
        fontFamily: 'inherit',
        resize: 'vertical',
        marginBottom: '12px',
      },
      draftTip: {
        fontSize: '13px',
        color: MUTE,
        marginBottom: '12px',
      },
      templateCard: {
        marginTop: '18px',
        padding: '18px 20px',
        borderRadius: '12px',
        background: SOFT,
        border: '1px solid ' + LINE,
      },
      templateTitle: {
        fontSize: '15.5px',
        fontWeight: 600,
        color: INK,
        marginBottom: '10px',
      },
      chatPanel: {
        marginTop: '18px',
        padding: '16px 18px',
        borderRadius: '12px',
        background: '#f8f9fb',
        border: '1px solid ' + LINE,
      },
      chatHead: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
      },
      chatTitle: {
        fontSize: '15.5px',
        fontWeight: 600,
        color: INK,
      },
      chatClear: {
        border: 0,
        background: 'none',
        color: MUTE,
        fontSize: '12px',
        cursor: 'pointer',
        fontFamily: 'inherit',
      },
      chatHint: {
        fontSize: '12.5px',
        color: MUTE,
        marginTop: '4px',
        marginBottom: '10px',
        lineHeight: 1.6,
      },
      chatList: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        margin: '12px 0',
      },
      chatUser: {
        alignSelf: 'flex-end',
        maxWidth: '88%',
        padding: '9px 13px',
        borderRadius: '12px',
        background: '#e9eef7',
        color: INK,
        fontSize: '14px',
        lineHeight: 1.7,
        whiteSpace: 'pre-wrap',
      },
      chatAi: {
        padding: '10px 14px',
        borderRadius: '12px',
        background: '#ffffff',
        border: '1px solid ' + LINE,
        color: INK,
        fontSize: '14px',
        lineHeight: 1.75,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      },
      chatErr: {
        fontSize: '12.5px',
        color: '#c0392b',
        background: '#fdf5f4',
        padding: '10px 12px',
        borderRadius: '8px',
        marginBottom: '10px',
        lineHeight: 1.65,
      },
      chatInput: {
        boxSizing: 'border-box',
        width: '100%',
        minHeight: '72px',
        padding: '10px 12px',
        borderRadius: '10px',
        border: '1px solid #d1d1d6',
        background: '#ffffff',
        color: INK,
        fontSize: '14px',
        lineHeight: 1.6,
        fontFamily: 'inherit',
        resize: 'vertical',
        marginBottom: '10px',
      },
      btn: {
        width: '100%',
        height: '46px',
        borderRadius: '11px',
        border: 0,
        cursor: 'pointer',
        background: INK,
        color: '#ffffff',
        fontSize: '15px',
        fontWeight: 600,
        fontFamily: 'inherit',
        marginTop: '12px',
      },
      btnDim: {
        background: '#d2d2d7',
        cursor: 'not-allowed',
      },
      btnGhost: {
        background: SOFT,
        color: INK,
      },
      hintBtn: {
        marginTop: '18px',
        padding: '10px 0',
        border: 0,
        borderTop: '1px solid ' + LINE,
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        cursor: 'pointer',
        fontSize: '13.5px',
        color: INK2,
        background: 'none',
        width: '100%',
        textAlign: 'left',
        fontFamily: 'inherit',
      },
      hintBox: {
        fontSize: '14px',
        color: INK2,
        marginTop: '8px',
        paddingLeft: '14px',
        borderLeft: '2.5px solid ' + LINE,
        lineHeight: 1.75,
      },
      fb: {
        marginTop: '20px',
        padding: '18px 20px',
        borderRadius: '12px',
        background: SOFT,
      },
      fbT: {
        fontSize: '16px',
        fontWeight: 600,
        marginBottom: '10px',
      },
      k: {
        fontSize: '12.5px',
        fontWeight: 600,
        color: MUTE,
        marginTop: '12px',
        marginBottom: '3px',
      },
      v: {
        fontSize: '14.5px',
        color: INK,
        lineHeight: 1.7,
      },
      quote: {
        fontSize: '14px',
        color: INK2,
        fontStyle: 'italic',
        lineHeight: 1.7,
      },
      big: {
        fontSize: '44px',
        fontWeight: 600,
        lineHeight: 1.2,
      },
      stat: {
        display: 'flex',
        gap: '28px',
        margin: '20px 0 26px',
        flexWrap: 'wrap',
      },
      statI: {
        fontSize: '13px',
        color: MUTE,
      },
      statN: {
        display: 'block',
        fontSize: '20px',
        color: INK,
        fontWeight: 600,
      },
    }

    function renderAnchorBlock(anchor) {
      return h('div', { style: CSS.anchorBox },
        h('div', { style: { ...CSS.k, marginTop: 0 } }, '所属课程'),
        h('div', { style: CSS.v }, anchor.courseLabel),
        h('div', { style: CSS.k }, '课堂原有定义 / 原话'),
        h('div', { style: CSS.quote }, anchor.originalDef),
        h('div', { style: CSS.k }, '这个词的大白话解释'),
        h('div', { style: CSS.v }, anchor.plainExplain),
      )
    }

    function Panel() {
      const [imports, setImports] = useState(loadImports())
      const [hidden, setHidden] = useState(loadHidden())
      const [skippedIds, setSkippedIds] = useState(loadSkipped())
      const [mode, setMode] = useState('mcq') // 'mcq' | 'feynman' | 'interview'
      const [sel, setSel] = useState(['11-24'])
      const [all, setAll] = useState(false)
      const [count, setCount] = useState(12)
      const [screen, setScreen] = useState('setup')
      const [queue, setQueue] = useState([])
      const [i, setI] = useState(0)

      // 选择题状态
      const [picked, setPicked] = useState(null)
      const [revealed, setRevealed] = useState(false)
      const [ok, setOk] = useState(false)
      const [hintOpen, setHintOpen] = useState(false)

      // 费曼 / 面试本地状态（不发给 AI 评分）
      const [anchorOpen, setAnchorOpen] = useState(false)
      const [draftText, setDraftText] = useState('')
      const [templateOpen, setTemplateOpen] = useState(false)

      // 统计与导入状态
      const [answered, setAnswered] = useState([])
      const [skippedCount, setSkippedCount] = useState(0)
      const [impText, setImpText] = useState('')
      const [impTitle, setImpTitle] = useState('')
      const [impErr, setImpErr] = useState('')
      const [impInfo, setImpInfo] = useState('')
      const [dragOn, setDragOn] = useState(false)
      const [genBusy, setGenBusy] = useState(false)
      const [genSlide, setGenSlide] = useState(false)
      const [chat, setChat] = useState(loadChat())
      const [chatBusy, setChatBusy] = useState(false)
      const chatAbort = useRef(null)
      const [chatErr, setChatErr] = useState('')
      const [chatInput, setChatInput] = useState('')
      const [notice, setNotice] = useState('')
      const [genDone, setGenDone] = useState(false)
      const [ctxMenu, setCtxMenu] = useState(null)

      const allCards = () => EMBEDDED.concat(imports.reduce((a, m) => a.concat(m.cards), []))
      const materialsList = () => MATERIALS.filter((m) => hidden.indexOf(m.k) === -1)
        .concat(imports.filter((m) => hidden.indexOf(m.k) === -1).map((m) => ({ k: m.k, n: m.n, d: m.d })))
      const byMat = (m) => allCards().filter((c) => c.material === m)
      const matNameOf = (k) => {
        const found = materialsList().find((x) => x.k === k)
        return found ? (found.n + ' ' + found.d) : k
      }

      function toggleMat(k) {
        if (all) {
          setAll(false)
          setSel([k])
          return
        }
        setSel((prev) => prev.includes(k)
          ? (prev.length > 1 ? prev.filter((x) => x !== k) : prev)
          : [...prev, k])
      }

      function pool() {
        const t = todayStr()
        const skipSet = new Set(skippedIds)
        let list = all ? allCards().slice() : allCards().filter((c) => sel.includes(c.material))
        const filtered = list.filter((c) => !skipSet.has(c.id))
        list = filtered.length ? filtered : list
        return list.sort((a, b) => {
          const da = cardState(a.id).due
          const db = cardState(b.id).due
          const oa = da <= t ? 0 : 1
          const ob = db <= t ? 0 : 1
          if (oa !== ob) return oa - ob
          return da.localeCompare(db)
        })
      }

      function resetQuestionState() {
        setPicked(null)
        setRevealed(false)
        setOk(false)
        setHintOpen(false)
        setAnchorOpen(false)
        setDraftText('')
        setTemplateOpen(false)
      }

      function start() {
        const p = pool()
        if (!p.length) return
        const q = p.slice(0, count)
        setNotice(p.length < count ? `题库里只有 ${p.length} 道题，本轮先出 ${p.length} 道。` : '')
        setQueue(q)
        setI(0)
        setAnswered([])
        setSkippedCount(0)
        cancelChat()
        setChatErr('')
        setChatInput('')
        resetQuestionState()
        setScreen('quiz')
      }

      function moveNext(nextAnswered, nextSkipped) {
        cancelChat()
        setChatErr('')
        setChatInput('')
        const aList = nextAnswered || answered
        const sCount = nextSkipped !== undefined ? nextSkipped : skippedCount
        if (i + 1 >= queue.length) {
          setAnswered(aList)
          setSkippedCount(sCount)
          setScreen('result')
          return
        }
        setI(i + 1)
        resetQuestionState()
      }

      function submitMcq() {
        const c = queue[i]
        if (!c || picked === null) return
        const good = picked === c.correct
        setOk(good)
        setRevealed(true)
        grade(c.id, good, hintOpen)
        setAnswered((a) => [...a, { id: c.id, v: good ? 'correct' : 'wrong' }])
      }

      function skipIrrelevant() {
        const c = queue[i]
        if (!c) return
        const nextSkip = Array.from(new Set([...skippedIds, c.id]))
        setSkippedIds(nextSkip)
        saveSkipped(nextSkip)
        const nextCount = skippedCount + 1
        setSkippedCount(nextCount)
        moveNext(answered, nextCount)
      }

      function markSelfPass(passed) {
        const c = queue[i]
        if (!c) return
        grade(c.id, passed, false)
        const nextA = [...answered, { id: c.id, v: passed ? 'correct' : 'wrong' }]
        setAnswered(nextA)
        moveNext(nextA, skippedCount)
      }

      const dueCount = allCards().filter((c) => cardState(c.id).due <= todayStr()).length
      const total = all ? allCards().length : allCards().filter((c) => sel.includes(c.material)).length

      const modeMeta = {
        mcq: { title: '选择题卡片', desc: '点选即看解析，轻松过一遍' },
        feynman: { title: '费曼模板', desc: '附课程与原定义 + 大白话参考模板' },
        interview: { title: '面试框架', desc: '附课程与原定义 + 思路拆解、课堂依据、落地要点' },
      }

      /* ---------- 左侧栏 ---------- */
      const left = h('div', { style: CSS.left },
        h('div', { style: CSS.leftTop },
          h('div', { style: CSS.brand }, '学习复习  v10'),
          h('div', { style: CSS.leftSub }, `共 ${allCards().length} 题 · 今日到期 ${dueCount}`),
        ),

        h('div', { style: CSS.leftSection }, '复习模式'),
        h('div', { style: CSS.modeList },
          ['mcq', 'feynman', 'interview'].map((mKey) => {
            const active = mode === mKey
            return h('button', {
              key: mKey,
              type: 'button',
              style: { ...CSS.modeCard, ...(active ? CSS.modeCardOn : {}) },
              onClick: () => {
                setMode(mKey)
                setQueue([])
                setI(0)
                setAnswered([])
                setSkippedCount(0)
                resetQuestionState()
                setScreen('setup')
              },
            },
              h('div', { style: CSS.modeTitle }, modeMeta[mKey].title),
              h('div', { style: CSS.modeDesc }, modeMeta[mKey].desc),
            )
          }),
        ),

        h('div', { style: CSS.leftSection }, '资料范围'),
        h('div', { style: { padding: '0 16px 12px' } },
          h('div', {
            style: { padding: '12px 14px', borderRadius: '10px', border: '1px solid ' + LINE,
                     background: '#fff', marginBottom: '10px' },
          },
            h('div', { style: { fontSize: '13.5px', fontWeight: 600, color: INK } },
              all ? '全部资料' : `已选 ${sel.length} 份`),
            h('div', { style: { fontSize: '12.5px', color: MUTE, marginTop: '3px' } },
              `共 ${total} 题可用`),
          ),
          h('button', {
            type: 'button',
            style: { width: '100%', padding: '10px 12px', borderRadius: '9px',
                     border: '1px solid ' + LINE, background: '#fff', textAlign: 'center',
                     fontSize: '13.5px', color: INK, cursor: 'pointer', fontFamily: 'inherit' },
            onClick: () => setScreen('materials'),
          }, '管理资料'),
        ),

        h('div', { style: CSS.leftBot },
          h('div', { style: CSS.label }, '本轮题量'),
          h('div', { style: CSS.chips },
            [6, 12, 20].map((n) => h('button', {
              key: n,
              type: 'button',
              style: { ...CSS.chip, ...(count === n ? CSS.chipOn : {}) },
              onClick: () => setCount(n),
            }, n + ' 道'))),
          h('button', {
            type: 'button',
            style: { ...CSS.startBtn, ...(total ? {} : CSS.startDim) },
            disabled: !total,
            onClick: start,
          }, screen === 'setup' ? '开始复习' : '重新开始'),
        ),
      )

      /* ---------- 右侧 · 准备页 ---------- */
      const setupView = h('div', { style: CSS.wrap },
        h('div', { style: CSS.kicker }, '准备开始'),
        h('div', {
          style: { fontSize: '26px', fontWeight: 600, color: INK, marginTop: '6px', marginBottom: '12px' },
        }, modeMeta[mode].title),
        h('div', { style: { fontSize: '15px', color: INK2, lineHeight: 1.75, marginBottom: '24px' } },
          '在左侧勾选你想复习的资料范围并选择模式，点击「开始复习」。遇到不熟悉的归纳词时，可直接查看对应的课程出处、课堂原定义与大白话解释。'),
        h('div', {
          style: { display: 'flex', gap: '28px', flexWrap: 'wrap', paddingTop: '18px', borderTop: '1px solid ' + LINE },
        },
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(total)), '勾选范围可用题'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(count)), '本轮题量'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, modeMeta[mode].title), '当前模式'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, all ? '全部资料' : sel.join(' / ')), '已选范围'),
        ),
      )

      /* ---------- 右侧 · 做题页（三阶模式） ---------- */
      const c = queue[i]
      const quizView = c ? h('div', { style: CSS.wrap },
        h('div', { style: CSS.topBar },
          h('span', { style: CSS.kicker }, `${modeMeta[mode].title} · 第 ${i + 1} / ${queue.length} 题`),
          h('button', {
            type: 'button',
            style: CSS.skipBtn,
            onClick: skipIrrelevant,
          }, '跳过 · 与重点无关'),
        ),
        notice && h('div', { style: { fontSize: '14px', fontWeight: 700, color: INK, marginBottom: '14px' } },
          notice),
        h('div', { style: CSS.bar },
          h('i', { style: { ...CSS.barIn, width: ((i + 1) / queue.length * 100) + '%' } }),
        ),

        h('div', { style: CSS.courseBadge },
          `课程：${matNameOf(c.material)}${c.src ? ' · ' + c.src : ''} ｜ 考点：${c.concept || '核心概念'}`,
        ),

        mode === 'mcq' && h('div', {},
          h('div', { style: CSS.q }, c.q),
          c.options.map((o, idx) => {
            let st = { ...CSS.opt }
            if (revealed) {
              if (idx === c.correct) st = { ...st, ...CSS.optRight }
              else if (idx === picked) st = { ...st, ...CSS.optWrong }
            } else if (picked === idx) {
              st = { ...st, ...CSS.optOn }
            }
            return h('button', {
              key: idx + '|' + String(picked) + '|' + String(revealed),
              type: 'button',
              style: st,
              onClick: () => { if (!revealed) setPicked(idx) },
            }, h('b', { style: { marginRight: '10px' } }, String.fromCharCode(65 + idx) + '.'), o)
          }),

          !revealed && h('button', {
            type: 'button',
            style: { ...CSS.btn, ...(picked === null ? CSS.btnDim : {}) },
            disabled: picked === null,
            onClick: submitMcq,
          }, '提交答案'),

          c.hint && h('div', {},
            h('button', {
              type: 'button',
              style: CSS.hintBtn,
              onClick: () => setHintOpen(!hintOpen),
            }, (hintOpen ? '▾ ' : '▸ ') + '提示（想好了再看）'),
            hintOpen && h('div', { style: CSS.hintBox }, c.hint),
          ),

          revealed && h('div', { style: CSS.fb },
            h('div', { style: { ...CSS.fbT, color: ok ? '#1d7a3d' : '#c0392b' } },
              ok ? '回答正确' : '回答有偏差'),
            h('div', { style: CSS.k }, '标准答案'),
            h('div', { style: CSS.v }, c.a),
            c.quote && h('div', { style: CSS.k }, '课堂原定义 / 原话'),
            c.quote && h('div', { style: CSS.quote }, '「' + c.quote + '」'),
            c.conceptExplain && h('div', { style: CSS.k }, '名词大白话解释'),
            c.conceptExplain && h('div', { style: CSS.v }, c.conceptExplain),
          ),

          revealed && h('button', {
            type: 'button',
            style: CSS.btn,
            onClick: () => moveNext(),
          }, i + 1 >= queue.length ? '查看本轮小结' : '下一题'),
        ),

        mode === 'feynman' && (function () {
          const fv = buildFeynmanView(c, matNameOf(c.material))
          return h('div', {},
            h('div', { style: CSS.q }, fv.question),

            h('button', {
              type: 'button',
              style: CSS.anchorToggle,
              onClick: () => setAnchorOpen(!anchorOpen),
            }, (anchorOpen ? '▾ ' : '▸ ') + `没想起「${fv.anchor.concept}」？点看名词解释与课堂原定义`),

            anchorOpen && renderAnchorBlock(fv.anchor),

            h('div', { style: CSS.draftTip }, '本地草稿区（可留空不写，不会发给 AI 评分；写几个关键词帮自己理顺即可）'),
            h('textarea', {
              value: draftText,
              onChange: (e) => setDraftText(e.target.value),
              placeholder: '在这里写下你的大白话解释或关键词草稿…',
              style: CSS.draftBox,
            }),
            h('div', { style: { display: 'flex', gap: '10px', marginTop: '12px' } },
              h('button', {
                type: 'button',
                style: { ...CSS.btn, flex: 1, marginTop: 0 },
                onClick: () => setTemplateOpen(!templateOpen),
              }, templateOpen ? '收起参考模板' : '查看参考模板'),
              h('button', {
                type: 'button',
                style: { ...CSS.btn, ...CSS.btnGhost, flex: 1, marginTop: 0, border: '1px solid ' + LINE },
                onClick: () => moveNext(),
              }, i + 1 >= queue.length ? '看小结' : '下一题'),
            ),

            templateOpen && h('div', { style: CSS.templateCard },
              h('div', { style: { ...CSS.templateTitle, marginTop: 0 } }, '大白话讲透参考模板'),
              h('div', { style: CSS.v }, fv.template),
              h('div', { style: CSS.k }, '自我对照要点'),
              fv.checkPoints.map((pt, idx) => h('div', { key: idx, style: CSS.v }, '· ' + pt)),

              h('div', { style: { display: 'flex', gap: '10px', marginTop: '16px', flexWrap: 'wrap' } },
                h('button', {
                  type: 'button',
                  style: { ...CSS.btn, flex: 1, marginTop: 0 },
                  onClick: () => markSelfPass(true),
                }, '对照后觉得已掌握 → 下一题'),
                h('button', {
                  type: 'button',
                  style: { ...CSS.btn, ...CSS.btnGhost, flex: 1, marginTop: 0, border: '1px solid ' + LINE },
                  onClick: () => markSelfPass(false),
                }, '还需再顺一遍 → 下一题'),
              ),
            ),
          )
        })(),

        mode === 'interview' && (function () {
          const iv = buildInterviewView(c, matNameOf(c.material))
          return h('div', {},
            h('div', { style: CSS.q }, iv.question),

            h('button', {
              type: 'button',
              style: CSS.anchorToggle,
              onClick: () => setAnchorOpen(!anchorOpen),
            }, (anchorOpen ? '▾ ' : '▸ ') + `没想起「${iv.anchor.concept}」？点看名词解释与课堂原定义`),

            anchorOpen && renderAnchorBlock(iv.anchor),

            h('div', { style: CSS.draftTip }, '本地答题草稿（可留空，不发给 AI 评分；建议按【思路拆解】【结合课堂】【落地要点】列关键词）'),
            h('textarea', {
              value: draftText,
              onChange: (e) => setDraftText(e.target.value),
              placeholder: '思路拆解：从哪几个维度判断…\n结合课堂：资料里的依据…\n落地要点：最关键的行动或取舍…',
              style: CSS.draftBox,
            }),
            h('div', { style: { display: 'flex', gap: '10px', marginTop: '12px' } },
              h('button', {
                type: 'button',
                style: { ...CSS.btn, flex: 1, marginTop: 0 },
                onClick: openChat,
              }, templateOpen ? '收起 AI 对话' : '问 AI · 参考框架'),
              h('button', {
                type: 'button',
                style: { ...CSS.btn, ...CSS.btnGhost, flex: 1, marginTop: 0, border: '1px solid ' + LINE },
                onClick: () => moveNext(),
              }, i + 1 >= queue.length ? '看小结' : '下一题'),
            ),

            templateOpen && renderChatPanel(c),
          )
        })(),

      ) : h('div', { style: CSS.wrap }, '当前范围没有可用的题目。')

      /* ---------- 右侧 · 结果小结页 ---------- */
      const rightCount = answered.filter((a) => a.v === 'correct').length
      const pct = answered.length ? Math.round(rightCount / answered.length * 100) : 0
      const resultView = h('div', { style: CSS.wrap },
        h('div', { style: CSS.kicker }, '本轮小结'),
        h('div', { style: CSS.big }, answered.length ? (pct + '%') : '已完成'),
        h('div', { style: { fontSize: '15px', color: INK2, marginTop: '8px' } },
          `本轮完成 ${answered.length} 题（符合预期/掌握 ${rightCount} 题，跳过重点无关 ${skippedCount} 题）`),
        h('div', { style: CSS.stat },
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(rightCount)), '已掌握/答对'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(answered.length - rightCount)), '待再巩固'),
          h('div', { style: CSS.statI }, h('b', { style: CSS.statN }, String(skippedCount)), '跳过无关'),
        ),
        (answered.length - rightCount) > 0 && h('button', {
          type: 'button',
          style: CSS.btn,
          onClick: () => {
            const ids = answered.filter((a) => a.v !== 'correct').map((a) => a.id)
            const q = allCards().filter((c) => ids.indexOf(c.id) !== -1)
            if (!q.length) return
            setQueue(q)
            setI(0)
            setAnswered([])
            setSkippedCount(0)
            setNotice('')
            setChatErr('')
            setChatInput('')
            resetQuestionState()
            setScreen('quiz')
          },
        }, `重做错题（${answered.length - rightCount} 道）`),
        h('button', {
          type: 'button',
          style: { ...CSS.btn, ...CSS.btnGhost, border: '1px solid ' + LINE },
          onClick: () => setScreen('setup'),
        }, '返回设置'),
        h('button', {
          type: 'button',
          style: { ...CSS.btn, ...CSS.btnGhost, border: '1px solid ' + LINE },
          onClick: () => {
            if (window.confirm('确定清空本地复习进度记录吗？题库不会丢失。')) {
              store.clear()
              setScreen('setup')
            }
          },
        }, '清空进度'),
      )

      /* ---------- 资料导入与出题调用 ---------- */
      async function runGen(title, text) {
        const ids = candidateIds()
        if (!ids.length) throw new Error('找不到可用的会话，请先在 DSH 中打开一个对话会话后再试')
        const body = JSON.stringify({ title, text: text.slice(0, 12000) })
        let res = null
        let lastErr = ''
        for (const id of ids.slice(0, 8)) {
          let r
          try {
            r = await CTX.remote.commands.execute(id, '/review-gen ' + body, [])
          } catch (e) {
            lastErr = (e && e.message ? e.message : String(e)).slice(0, 200)
            continue
          }
          if (r && r.ok && r.value && r.value.result) {
            res = r.value.result
            try { window.localStorage.setItem('dsh-review-last-agent', id) } catch (e) {}
            break
          }
          const code = r && r.error && r.error.code
          lastErr = code ? code : JSON.stringify(r).slice(0, 160)
        }
        if (!res) throw new Error(lastErr || '所有会话均不可用')
        if (res.kind !== 'success') throw new Error(String(res.text || '').slice(0, 400))
        const raw = String(res.text || '')
        const arr = extractArray(raw)
        if (!arr) throw new Error('模型返回的内容解析不出题目数组，原文开头：' + raw.slice(0, 220))
        const m = normalizeImport({ title, cards: arr })
        if (!m.cards.length) {
          throw new Error('题目解析后全部无效（收到 ' + arr.length + ' 条，样例：' +
            JSON.stringify(arr[0]).slice(0, 260) + '）')
        }
        return m
      }

      function exportBackup() {
        const payload = {
          format: 'dsh-review-backup',
          version: 1,
          exportedAt: new Date().toISOString(),
          panel: store.get(),
          imports: loadImports(),
          sources: loadSources(),
          hidden: loadHidden(),
          skipped: loadSkipped(),
          chat: loadChat(),
        }
        const blob = new window.Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' })
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'dsh-review-backup-' + new Date().toISOString().slice(0, 10) + '.json'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        window.URL.revokeObjectURL(url)
      }

      function importBackup(file) {
        if (!file) return
        const r = new window.FileReader()
        r.onload = () => {
          try {
            const d = JSON.parse(String(r.result || '{}'))
            if (!d || d.format !== 'dsh-review-backup') {
              window.alert('这不是复习插件的备份文件。')
              return
            }
            if (!window.confirm('恢复备份会覆盖当前的题库、进度和 AI 对话记录，确定吗？')) return
            store.set(d.panel || {})
            saveImports(d.imports || []); setImports(d.imports || [])
            writeJson(SRC_KEY, d.sources || {})
            saveHidden(d.hidden || []); setHidden(d.hidden || [])
            saveSkipped(d.skipped || []); setSkippedIds(d.skipped || [])
            saveChatAll(d.chat || {}); setChat(d.chat || {})
            window.alert('已恢复：' + (d.imports || []).length + ' 份资料')
            setScreen('setup')
          } catch (e) {
            window.alert('备份文件读不出来：' + (e && e.message ? e.message : String(e)))
          }
        }
        r.readAsText(file)
      }

      function cancelChat() {
        if (chatAbort.current) {
          try { chatAbort.current.abort() } catch (e) {}
          chatAbort.current = null
        }
        setChatBusy(false)
      }

      function questionOfCard(c) {
        if (!c) return ''
        if (mode === 'interview') return buildInterviewView(c, matNameOf(c.material)).question
        if (mode === 'feynman') return buildFeynmanView(c, matNameOf(c.material)).question
        return c.q || ''
      }

      function chatCardOf(c) {
        return {
          concept: c.concept || '',
          conceptExplain: c.conceptExplain || '',
          q: c.q || '',
          options: c.options || [],
          correct: c.correct,
          a: c.a || '',
          hint: c.hint || '',
          src: c.src || '',
          quote: c.quote || '',
          feynmanQuestion: c.feynmanQuestion || '',
          feynmanTemplate: c.feynmanTemplate || '',
          checkPoints: c.checkPoints || [],
          interviewQuestion: c.interviewQuestion || '',
          opening: c.opening || '',
          bodyPoints: c.bodyPoints || [],
          closing: c.closing || '',
          pitfall: c.pitfall || '',
        }
      }

      function putChat(cid, msgs) {
        const all = { ...loadChat() }
        if (msgs && msgs.length) all[cid] = { messages: msgs, at: new Date().toISOString() }
        else delete all[cid]
        saveChatAll(all)
        setChat(all)
      }

      async function sendChat(text) {
        const c = queue[i]
        if (!c || chatBusy || chatAbort.current) return
        const msg = String(text === undefined || text === null ? '' : text).trim()
        if (!msg) return
        const old = Array.isArray(chat[c.id] && chat[c.id].messages) ? chat[c.id].messages : []
        const thread = old.concat([{ role: 'user', text: msg }])
        putChat(c.id, thread)
        setChatInput('')
        setChatErr('')
        setChatBusy(true)
        const ctl = new window.AbortController()
        chatAbort.current = ctl
        try {
          const ids = candidateIds()
          if (!ids.length) throw new Error('没有可用会话')
          const body = JSON.stringify({
            mode,
            question: questionOfCard(c),
            card: chatCardOf(c),
            draft: draftText,
            messages: thread.slice(-16),
          })
          let res = null
          let lastErr = ''
          for (const id of ids.slice(0, 6)) {
            let r
            try {
              r = await CTX.remote.commands.execute(id, '/review-chat ' + body, [], ctl.signal)
            } catch (e) {
              if (ctl.signal.aborted) return
              lastErr = (e && e.message ? e.message : String(e)).slice(0, 200)
              continue
            }
            if (r && r.ok && r.value && r.value.result) { res = r.value.result; break }
            lastErr = (r && r.error && r.error.code) ? r.error.code : JSON.stringify(r).slice(0, 160)
          }
          if (!res) throw new Error(lastErr || '所有会话都不可用')
          if (res.kind !== 'success') throw new Error(String(res.text || '').slice(0, 400))
          const reply = String(res.text || '').trim()
          if (!reply) throw new Error('AI 没有返回内容')
          putChat(c.id, thread.concat([{ role: 'assistant', text: reply }]))
        } catch (e) {
          if (!ctl.signal.aborted) setChatErr('AI 回答失败：' + (e && e.message ? e.message : String(e)))
        } finally {
          if (chatAbort.current === ctl) {
            chatAbort.current = null
            setChatBusy(false)
          }
        }
      }

      function openChat() {
        const c = queue[i]
        if (!c) return
        if (templateOpen) { setTemplateOpen(false); return }
        setTemplateOpen(true)
        setChatErr('')
        const history = Array.isArray(chat[c.id] && chat[c.id].messages) ? chat[c.id].messages : []
        if (history.length) return
        const myDraft = String(draftText || '').trim()
        const starter = myDraft
          ? '请按【思路拆解】【结合课堂】【落地要点】给我这道题的参考答案，并指出我这份草稿哪里有问题、漏了什么：\n' + myDraft
          : '请按【思路拆解】【结合课堂】【落地要点】给我这道题的参考答案。'
        sendChat(starter)
      }

      function clearChat() {
        const c = queue[i]
        if (!c) return
        if (!window.confirm('清空这道题的 AI 对话？')) return
        cancelChat()
        putChat(c.id, [])
        setChatErr('')
      }

      function renderChatPanel(c) {
        const history = Array.isArray(chat[c.id] && chat[c.id].messages) ? chat[c.id].messages : []
        const canSend = !chatBusy && !!String(chatInput || '').trim()
        return h('div', { style: CSS.chatPanel },
          h('div', { style: CSS.chatHead },
            h('div', { style: CSS.chatTitle }, '和 AI 聊这道题'),
            history.length > 0 && h('button', {
              type: 'button',
              style: CSS.chatClear,
              onClick: clearChat,
            }, '清空对话'),
          ),
          h('div', { style: CSS.chatHint }, '结合这张卡、课堂原话和你上面的草稿直接回答；资料没依据时会直说。'),
          history.length > 0 && h('div', { style: CSS.chatList },
            history.map((m, k) => h('div', {
              key: k,
              style: m.role === 'user' ? CSS.chatUser : CSS.chatAi,
            }, m.text)),
          ),
          chatErr && h('div', { style: CSS.chatErr }, chatErr),
          h('textarea', {
            value: chatInput,
            onChange: (e) => setChatInput(e.target.value),
            placeholder: '哪里不对、哪里不懂，直接问…（⌘/Ctrl + Enter 发送）',
            style: CSS.chatInput,
            onKeyDown: (e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                sendChat(chatInput)
              }
            },
          }),
          h('div', { style: { display: 'flex', gap: '10px', marginBottom: '14px' } },
            h('button', {
              type: 'button',
              disabled: !canSend,
              style: { ...CSS.btn, flex: 1, marginTop: 0, ...(canSend ? {} : CSS.btnDim) },
              onClick: () => sendChat(chatInput),
            }, chatBusy ? 'AI 正在回答…' : '发送'),
            h('button', {
              type: 'button',
              disabled: chatBusy,
              style: { ...CSS.btn, ...CSS.btnGhost, flex: 1, marginTop: 0, border: '1px solid ' + LINE, ...(chatBusy ? CSS.btnDim : {}) },
              onClick: () => sendChat('请再给我一份这道题的参考答案。'),
            }, '再要一份参考'),
          ),
          h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
            h('button', {
              type: 'button',
              style: { ...CSS.btn, flex: 1, marginTop: 0 },
              onClick: () => markSelfPass(true),
            }, '答顺了 → 下一题'),
            h('button', {
              type: 'button',
              style: { ...CSS.btn, ...CSS.btnGhost, flex: 1, marginTop: 0, border: '1px solid ' + LINE },
              onClick: () => markSelfPass(false),
            }, '下次再练 → 下一题'),
          ),
        )
      }

      async function generate() {
        setGenBusy(true)
        setGenSlide(false)
        setGenDone(false)
        setImpErr('')
        setImpInfo('正在根据资料生成题目与参考模板，请稍候…')
        const timer = window.setInterval(() => { setGenSlide((v) => !v) }, 900)
        try {
          const m = await runGen(impTitle || '导入资料', impText)
          saveSource(m.k, { title: impTitle || '导入资料', text: impText.slice(0, 12000) })
          const next = imports.concat([m])
          setImports(next)
          saveImports(next)
          setSel([m.k])
          setAll(false)
          setGenDone(true)
          setImpInfo(`已完成：生成 ${m.cards.length} 道题，已加入左侧资料列表`)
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
        setImpTitle(baseName(name))
        if (/\.docx$/i.test(name)) {
          const r = new window.FileReader()
          r.onload = async () => {
            try {
              const txt = await docxToText(r.result)
              setImpText(txt)
              setImpErr('')
              setImpInfo(`已读取「${name}」，共 ${txt.length} 字`)
            } catch (e) {
              setImpErr('读取 Word 失败：' + (e && e.message ? e.message : String(e)))
            }
          }
          r.readAsArrayBuffer(file)
          return
        }
        const r = new window.FileReader()
        r.onload = () => {
          const txt = String(r.result || '')
          setImpText(txt)
          setImpErr('')
          setImpInfo(`已读取「${name}」，共 ${txt.length} 字`)
        }
        r.readAsText(file)
      }

      function screenMaterials() {
        const rows = materialsList()
        return h('div', { style: CSS.wrap },
          h('div', { style: CSS.kicker }, '资料'),
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', marginTop: '6px', marginBottom: '6px' } },
            h('div', { style: { fontSize: '24px', fontWeight: 600 } }, '管理资料'),
            h('div', { style: { fontSize: '13.5px', color: MUTE } },
              all ? '当前：全部资料' : `已选 ${sel.length} 份 · 共 ${total} 题`),
          ),
          h('div', { style: { fontSize: '13px', color: INK2, marginBottom: '16px' } },
            '勾选要复习的资料；右键可以隐藏或删除。'),

          h('div', {
            style: { ...CSS.row, ...(all ? CSS.rowOn : {}), marginBottom: '8px' },
            onClick: () => setAll(true),
          },
            h('input', {
              type: 'checkbox', checked: !!all,
              onChange: () => setAll(true), onClick: (e) => e.stopPropagation(),
              style: { width: '16px', height: '16px', margin: 0, cursor: 'pointer', accentColor: INK },
            }),
            h('span', { style: { minWidth: 0, flex: 1 } },
              h('div', { style: CSS.rowName }, '综合考试'),
              h('div', { style: CSS.rowSub }, '全部资料混合抽题'),
            ),
            h('span', { style: CSS.cnt }, String(allCards().length)),
          ),

          rows.map((m) => {
            const on = !all && sel.includes(m.k)
            return h('div', {
              key: m.k,
              style: { ...CSS.row, ...(on ? CSS.rowOn : {}) },
              onClick: () => toggleMat(m.k),
              onContextMenu: (e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, m }) },
            },
              h('input', {
                type: 'checkbox', checked: !!on,
                onChange: () => toggleMat(m.k), onClick: (e) => e.stopPropagation(),
                style: { width: '16px', height: '16px', margin: 0, cursor: 'pointer', accentColor: INK },
              }),
              h('span', { style: { minWidth: 0, flex: 1 } },
                h('div', { style: CSS.rowName }, m.d ? m.n + ' · ' + m.d : m.n),
              ),
              h('span', { style: CSS.cnt }, String(byMat(m.k).length) + ' 题'),
            )
          }),

          h('div', { style: { display: 'flex', gap: '8px', marginTop: '16px', flexWrap: 'wrap' } },
            h('button', {
              type: 'button',
              style: { ...CSS.btn, flex: 1, marginTop: 0 },
              onClick: () => {
                setScreen('import')
                setImpText(''); setImpErr(''); setImpInfo(''); setGenDone(false)
              },
            }, '＋ 导入资料'),
            h('button', {
              type: 'button',
              style: { ...CSS.btn, ...CSS.btnGhost, flex: '0 0 auto', padding: '0 20px',
                       marginTop: 0, border: '1px solid ' + LINE },
              onClick: () => setScreen('setup'),
            }, '返回'),
          ),

          h('div', { style: { marginTop: '18px', paddingTop: '16px', borderTop: '1px solid ' + LINE } },
            h('div', { style: { fontSize: '12.5px', color: MUTE, marginBottom: '10px' } },
              '备份：把题库、进度和 AI 对话记录存成一个文件，换设备时导回来。'),
            h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
              h('button', {
                type: 'button',
                style: { ...CSS.chip },
                onClick: exportBackup,
              }, '导出备份'),
              h('label', {
                style: { ...CSS.chip, display: 'inline-block' },
              }, '导入备份',
                h('input', {
                  type: 'file', accept: '.json', style: { display: 'none' },
                  onChange: (e) => importBackup(e.target.files && e.target.files[0]),
                }),
              ),
            ),
          ),

          hidden.length > 0 && h('div', {
            style: { marginTop: '14px', fontSize: '12.5px', color: MUTE, cursor: 'pointer' },
            onClick: () => { setHidden([]); saveHidden([]) },
          }, `恢复 ${hidden.length} 份已隐藏的资料`),

          skippedIds.length > 0 && h('div', {
            style: { marginTop: '6px', fontSize: '12.5px', color: MUTE, cursor: 'pointer' },
            onClick: () => { setSkippedIds([]); saveSkipped([]) },
          }, `恢复 ${skippedIds.length} 道已跳过的题目`),
        )
      }

      function screenImport() {
        return h('div', { style: CSS.wrap },
          h('div', { style: CSS.kicker }, '导入资料'),
          h('div', { style: { fontSize: '24px', fontWeight: 600, marginTop: '6px', marginBottom: '12px' } },
            '导入整理后的学习笔记'),
          h('div', {
            style: {
              padding: '12px 16px',
              borderRadius: '10px',
              background: SOFT,
              fontSize: '13.5px',
              color: INK2,
              marginBottom: '16px',
            },
          }, '建议先在线下顺一遍专业术语错别字并删去口水话，资料长短不限。'),

          h('div', {
            onDragOver: (e) => { e.preventDefault(); setDragOn(true) },
            onDragLeave: () => setDragOn(false),
            onDrop: (e) => {
              e.preventDefault()
              setDragOn(false)
              const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]
              readFile(f)
            },
            style: {
              border: '1.5px dashed ' + (dragOn ? INK : '#c7c7cc'),
              background: dragOn ? SOFT : '#ffffff',
              borderRadius: '12px',
              padding: '24px 18px',
              textAlign: 'center',
              fontSize: '14px',
              color: INK2,
              marginBottom: '14px',
            },
          },
            h('div', {}, '把 .docx / .txt / .md / .srt 拖到这里，或 '),
            h('label', { style: { color: INK, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' } },
              '选择本地文件',
              h('input', {
                type: 'file',
                accept: '.txt,.md,.srt,.docx',
                style: { display: 'none' },
                onChange: (e) => readFile(e.target.files && e.target.files[0]),
              }),
            ),
          ),

          h('textarea', {
            value: impText,
            onChange: (e) => setImpText(e.target.value),
            placeholder: '也可以直接把整理好的笔记内容粘贴到这里…',
            style: { ...CSS.draftBox, minHeight: '190px' },
          }),

          impInfo && h('div', { style: { fontSize: '13.5px', color: '#1d7a3d', marginTop: '6px' } }, impInfo),
          impErr && h('div', {
            style: {
              fontSize: '13.5px',
              color: '#c0392b',
              marginTop: '10px',
              background: '#fdf5f4',
              padding: '12px 14px',
              borderRadius: '10px',
              lineHeight: 1.65,
            },
          }, impErr),
          genDone && h('div', { style: { fontSize: '14px', color: '#1d7a3d', fontWeight: 600, marginTop: '10px' } },
            '✓ 已生成题目并加入左侧列表'),

          genBusy && h('div', { style: { marginTop: '12px' } },
            h('div', { style: { height: '4px', background: LINE, borderRadius: '99px', overflow: 'hidden' } },
              h('i', {
                style: { display: 'block', height: '100%', width: '34%', background: INK, borderRadius: '99px',
                         transform: genSlide ? 'translateX(190%)' : 'translateX(0)',
                         transition: 'transform .9s ease-in-out' },
              })),
            h('div', { style: { fontSize: '12.5px', color: INK2, marginTop: '8px' } }, '正在出题…'),
          ),

          h('div', { style: { display: 'flex', gap: '10px', marginTop: '16px' } },
            h('button', {
              type: 'button',
              style: { ...CSS.btn, ...CSS.btnGhost, flex: 1, marginTop: 0, border: '1px solid ' + LINE, width: 'auto' },
              onClick: () => setScreen('setup'),
            }, '返回'),
            h('button', {
              type: 'button',
              disabled: genBusy || !impText.trim(),
              style: { ...CSS.btn, flex: 1, marginTop: 0, ...(genBusy || !impText.trim() ? CSS.btnDim : {}) },
              onClick: generate,
            }, genBusy ? '正在出题…' : '让 AI 出题'),
          ),
        )
      }

      const menu = ctxMenu && h('div', {
        style: { position: 'fixed', inset: 0, zIndex: 1200 },
        onClick: () => setCtxMenu(null),
      },
        h('div', {
          style: {
            position: 'fixed',
            left: ctxMenu.x,
            top: ctxMenu.y,
            minWidth: '150px',
            background: '#ffffff',
            border: '1px solid ' + LINE,
            borderRadius: '10px',
            boxShadow: '0 10px 28px rgba(0,0,0,0.14)',
            padding: '6px',
          },
          onClick: (e) => e.stopPropagation(),
        },
          ctxMenu.m.k.indexOf('imp-') === 0 && h('div', {
            style: { padding: '9px 14px', fontSize: '13.5px', color: INK, cursor: 'pointer', borderRadius: '6px' },
            onClick: () => {
              const target = ctxMenu.m
              setCtxMenu(null)
              const v = window.prompt('重命名这份资料', target.n)
              if (!v || !v.trim()) return
              const next = imports.map((x) => (x.k === target.k ? { ...x, n: v.trim(), d: '' } : x))
              setImports(next); saveImports(next)
            },
          }, '重命名'),

          h('div', {
            style: { padding: '9px 14px', fontSize: '13.5px', color: INK, cursor: 'pointer', borderRadius: '6px' },
            onClick: () => {
              const target = ctxMenu.m
              setCtxMenu(null)
              const nx = hidden.concat([target.k])
              setHidden(nx); saveHidden(nx)
              setSel((prev) => {
                const left = prev.filter((x) => x !== target.k)
                return left.length ? left : (allCards()[0] ? [allCards()[0].material] : prev)
              })
            },
          }, '隐藏（可恢复）'),

          (() => {
            const isImp = ctxMenu.m.k.indexOf('imp-') === 0
            return h('div', {
              style: { padding: '9px 14px', fontSize: '13.5px', borderRadius: '6px',
                       color: isImp ? '#c0392b' : MUTE,
                       cursor: isImp ? 'pointer' : 'not-allowed' },
              onClick: () => {
                if (!isImp) return
                const target = ctxMenu.m
                setCtxMenu(null)
                const next = imports.filter((x) => x.k !== target.k)
                setImports(next); saveImports(next)
                const srcAll = loadSources()
                if (srcAll[target.k]) { delete srcAll[target.k]; writeJson(SRC_KEY, srcAll) }
                setSel((prev) => {
                  const left = prev.filter((x) => x !== target.k)
                  return left.length ? left : (allCards()[0] ? [allCards()[0].material] : prev)
                })
              },
            }, isImp ? '删除（不可恢复）' : '删除（内置资料不可删）')
          })(),
        ),
      )

      return h('div', { style: CSS.root },
        left,
        h('div', { style: CSS.right },
          screen === 'setup' ? setupView : screen === 'materials' ? screenMaterials() : screen === 'import' ? screenImport() : screen === 'quiz' ? quizView : resultView,
        ),
        menu,
      )
    }

    return {
      inject: ['slots', 'remote', 'remote.commands', 'sessions'],
      apply(ctx) {
        CTX = ctx
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'review',
          order: 30,
          label: '复习',
        }, function ReviewIcon() {
          return h('svg', {
            viewBox: '0 0 16 16',
            width: 16,
            height: 16,
            'aria-hidden': true,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.5,
            strokeLinecap: 'round',
          },
            h('circle', { cx: 8, cy: 7, r: 4.2 }),
            h('path', { d: 'M8 2.6v1.6M8 9.8v1.6M3.6 7h1.6M10.8 7h1.6' }),
            h('path', { d: 'M5.2 13.2l5.6-1.8' }),
          )
        }))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'review',
        }, Panel))
      },
    }
  },
})
