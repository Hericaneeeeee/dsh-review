> ⚠️ 这份是 2026-12-05 写给 GrokBot 的发布操作单，**已执行完毕**（仓库已有 5 个提交、remote 已配）。留档用；当前状态看 `STATUS.md`。

# 交给 GrokBot 的操作说明

这是一个 **DeepSeek Harness（DSH）插件包**，需要发布到 GitHub，并生成一个「插件市场索引」。

## 文件说明

| 文件 | 作用 | 能不能改 |
|---|---|---|
| `package.json` | 包清单，`dsh` 字段是 DSH 要求的，**必须保留** | 只改 homepage / repository |
| `index.js` | Host 半（Node） | 不要改 |
| `client.js` | 前端半（浏览器） | 不要改 |
| `cordis.patch.yml` | 挂载声明 | 不要改 |
| `icon.svg` | 图标 | 不要改 |
| `market/index.json` | **插件市场索引**，要填仓库地址和 commit | 改这两处 |
| `README.md` / `INSTALL.md` / `LICENSE` | 文档 | 可改 |
| `NOTES.md` | 设计记录 | 保留 |

包名是 `dsh-review`，版本 `0.2.0`。**不要改名、不要改版本号**，否则索引和安装会对不上。

---

## 要做的事（四步）

### 第 1 步：推送到仓库

目标仓库：`https://github.com/Hericaneeeeee/dsh-review`（public，已创建，为空）

```bash
cd dsh-review
git init
git add -A
git -c user.name="何照宁" -c user.email="hezhaoning@example.com" commit -m "复习插件 v0.2.0"
git remote add origin https://github.com/Hericaneeeeee/dsh-review.git
git branch -M main
git push -u origin main
```

> 这台 Mac 的网络访问 GitHub 需要代理（`127.0.0.1:17891`），如果在本机执行：
> `git config http.proxy http://127.0.0.1:17891`
> 在其他环境执行则不需要。

### 第 2 步：拿到 commit SHA

```bash
git rev-parse HEAD
```

得到 40 位十六进制字符串。

### 第 3 步：填索引

打开 `market/index.json`，把这一行：

```json
"commit": "把这里换成 40 位 commit SHA"
```

替换成第 2 步拿到的 SHA。**其它字段都已经填好，不要动。**

### 第 4 步：提交索引并再推一次

```bash
git add market/index.json
git commit -m "填入插件索引的提交号"
git push
```

---

## 完成后应该有的结果

仓库 `main` 分支里有：`package.json`、`index.js`、`client.js`、`cordis.patch.yml`、`icon.svg`、`market/index.json`、文档若干。

**索引的公开地址**将是：

```
https://raw.githubusercontent.com/Hericaneeeeee/dsh-review/main/market/index.json
```

把这个地址发回给用户，他要在 DSH「插件市场 → Discover」里添加它。

---

## 索引格式参考（已经写好，不需要重新生成）

```json
{
  "format": 1,
  "title": { "zh": "复习插件索引" },
  "metadata": { "categories": { "learning": { "title": { "zh": "学习" } } } },
  "plugins": [
    {
      "name": "dsh-review",
      "versions": [
        {
          "version": "0.2.0",
          "publishTimestamp": 1764940000,
          "source": {
            "type": "git",
            "url": "https://github.com/Hericaneeeeee/dsh-review.git",
            "commit": "<40 位 SHA>"
          },
          "engines": { "dsh": ">=0.2.2-rc.5" }
        }
      ]
    }
  ]
}
```

**注意**：`source.type` 是 `git`，所以**不需要发布到 npm**，只要有 public 仓库和 commit 就够。
