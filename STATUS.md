# 现状交接

> 2026-12-25 ｜ 给新会话读的第一个文件

## 一句话

**dsh-review 0.2.0 已发布 GitHub、已装进桌面 profile，左侧「复习」可用。**
设计细节看 `NOTES.md`；`HANDOFF.md` 是给 GrokBot 的发布操作单，**已经做完，仅留档**。

## 当前状态

| 项 | 值 |
|---|---|
| 版本 | 0.2.0（界面左上角标记 v12） |
| 仓库 | https://github.com/Hericaneeeeee/dsh-review （最新提交见 `git log -1`） |
| 市场索引 | https://raw.githubusercontent.com/Hericaneeeeee/dsh-review/main/market/index.json |
| 安装 | 桌面 profile 的 bundles 里有 `dsh-review`，依赖指向本目录 |
| 未提交 | 无 |

## 文件地图

| 文件 | 作用 |
|---|---|
| `index.js` | Host 半（Node）：工具注册、存储、组题逻辑 |
| `client.js` | 前端半：侧边栏「复习」、复习界面 |
| `cordis.patch.yml` | 挂载声明 |
| `NOTES.md` | 设计记录（**开头写着「仅记录，未实施」——那是当时的草稿状态**） |
| `HANDOFF.md` | 发布到 GitHub 的操作单（已完成） |
| `README.md` | 给用户看的说明 |
| `market/index.json` | 插件市场索引 |
| `docs/` | 其他文档 |

## 已完成

- 三种练法：**选择题 / 费曼模板 / 面试框架**
- 资料导入：.docx / .srt / .txt / .md
- ~~**联网核实**~~：已删（2026-12-25）；**面试参考框架改成直接和 AI 对话**（`review-chat` 命令，走当前会话的模型）
- **样例与上传资料已清**（2026-12-25）：内置 2 道示例题、旧上传的 2 份资料（33 题）以及进度/对话/联网记录，在 v11 首次加载时一次性清空
- **三种模式都有 AI 对话**（2026-12-25 v12）：选择题答完问 AI、费曼看参考模板、面试要参考框架；不再只有面试有
- 备份
- 插件市场索引 + 市场安装方式
- **面试模式与 v9 对齐**（2026-12-25）：界面/文档去掉「总-分-总」，改为「思路拆解 → 结合课堂 → 落地要点」

## 下一步

- 没有指定任务。**注意**：早先在这里写的「出题前设置界面 / 难度↔题型联动」已被 `NOTES.md` 的 v9 决定推翻——难度选择明确不要，题型已被三种模式取代；模式 / 资料范围 / 题量就在左侧。
- 再往下可做：按 NOTES 末尾「场景记录：面试答题」的规则，用一份真实资料重新出一轮题，看面试框架是否真的答到点上。

## 已知的坑

- 改完 `index.js`（Host 半）要**完全退出 DSH 再重开**才生效
- **profile 里的 `node_modules/dsh-review` 是安装时的硬链接副本**：在源码目录改完 `client.js` 后，要 `cp` 同步到 `~/.dsh/profiles/desktop/node_modules/dsh-review/`（用补丁工具改会断开硬链接，profile 里的旧副本不会变），再重启。
- 本机 git 配的代理 `127.0.0.1:17891` 现在连不上；直连 GitHub 可用：`git -c http.proxy= -c https.proxy= push`。
- profile 插件**不能** `import @deepseek-ai/*`（报 ERR_MODULE_NOT_FOUND），要用裸对象注册工具
- 升级 DSH 之后插件若加载失败，先用 `dsh-upgrade-plugin` 这份 skill 排查

## 新会话怎么开头

```
继续 dsh-review 插件，目录 /Users/huayu/Documents/deepseek-harness/default-workspace/dsh-review/
先读 STATUS.md，再看 NOTES.md
```
