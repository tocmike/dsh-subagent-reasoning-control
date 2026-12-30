# DSH 子智能体推理强度控制

一个精简的 DeepSeek Harness（DSH）设置插件：在 **设置 → 子智能体推理** 中，用一个开关和下拉框控制 `subagent` 与 `subagent_fork` 的默认推理强度。

支持 `low` / `medium` / `high` / `max` 四档，默认预设为 `medium`，安装后开关默认关闭。

## 功能

- **开关控制**：关闭时保留 DSH 原有配置；开启后把档位写入 `tool-subagent` 和 `tool-subagent-fork`。
- **即时切换**：开启状态下切换档位，会立即更新两个工具配置。
- **无损还原**：开启前保存原配置快照；关闭时恢复原有的 `reasoningEffort`、独立 `defaultModel` 及其他字段。
- **预设记忆**：关闭状态下仍可预选档位，下次开启直接使用。
- **零额外依赖**：仅使用 DSH 插件 API、Node.js 内置模块和设置页注入的 React。

## 安装

已在 **DSH Desktop 0.4.0-rc.2** 验证，要求 DSH 版本不低于 `0.4.0-alpha.0`。

### 从 GitHub 安装

在 DSH 的 **Plugins / 插件** 页面添加 Git 规格：

```text
github:tocmike/dsh-subagent-reasoning-control
```

也可以克隆仓库后，在插件页面选择本地目录安装：

```powershell
git clone https://github.com/tocmike/dsh-subagent-reasoning-control.git
```

安装完成后刷新页面，在 **设置 → 子智能体推理** 中启用。

## 使用

1. 打开 **启用推理强度控制**。
2. 选择 **默认推理强度**：低、中、高或最高。
3. 新建一个没有显式指定模型路由的子智能体任务，它会继承父会话的模型并使用所选推理强度。

开关关闭时，下拉框只保存下次开启使用的预设，不会修改正在生效的子智能体配置。

### 关于独立默认模型

DSH 官方在 `subagent-model-selection-settings.defaultModel` 存在时，会优先使用该模型并忽略工具顶层的 `reasoningEffort`。因此开启本插件后，如果检测到独立默认模型，会临时移除该 `defaultModel`，让子任务改为继承父会话模型，从而让所选强度生效；关闭开关时会恢复原值。

如果你必须让子智能体固定使用另一个模型，请不要启用本插件，或在该模型中自行验证其推理强度映射。

## 作用范围

- 只影响调用时**未显式传入** `provider` / `model` 路由的子任务。
- 继承调用发生时父会话的模型路由；父会话之后切换模型，新子会话也会跟随。
- 具体推理强度和可用档位由当前模型供应商决定；本插件只写入配置，不修改 DSH 源码。
- 状态保存在当前 profile 目录的 `.subagent-reasoning-control.json`。

## 开发

仓库结构：

```text
lib/index.js             服务端插件：配置快照、写入、回滚与 API
lib/client.js            设置页开关与下拉面板
cordis.patch.yml         将面板注册到 settings.section
test/lifecycle.test.mjs  生命周期与 API 测试（无额外依赖）
package.json             DSH bundle / client 声明
```

本地校验：

```powershell
node --check .\lib\index.js
node --check .\lib\client.js
npm test
```

修改服务端代码后，在插件管理中禁用再启用插件即可重载；修改客户端面板后刷新设置页即可。

## License

[MIT](./LICENSE)
