# 构建

使用 Node.js 24 和 npm。

```sh
npm ci
npm run check
npm test
npm run build
node scripts/check-release.mjs
```

安装包生成于 `artifacts/package.zip`。构建按明确清单收集文件；`README.plugin.md` 原样映射为包内 `README.md`，图片可离线读取。两份 README 保持一致。

`tests/` 为不连接思源的单元测试，`scripts/fixtures/` 仅包含版式参数基准。单元测试不能代替真实客户端的安装、升级、停用恢复和导航验证。
