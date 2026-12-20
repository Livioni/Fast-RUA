# Fast-RUA 实机回放

在仓库根目录运行以下命令，用浏览器打开 [本地回放库](http://127.0.0.1:8080/)。

```sh
python3 visualization/server.py
```

服务只绑定本机 `127.0.0.1`。可用 `--port 8081` 换端口，前台运行时按 Ctrl+C 停止。使用 Python 3.9 及以上版本和能解码 H.264 的现代浏览器。运行时无需安装 Node.js、Python 第三方包或加载在线资源。

## 使用

- 点击任务标签或「回放库」打开列表。任务、状态、数据三组标签可多选，组内取并集，组间取交集。搜索支持指令、任务名和目录名。相同任务用录制时间区分。
- 默认展示 `multistep2`。点击播放，或按空格暂停与继续。方向键左右切换推理轮次，配合 Shift 跳转 5 秒。按 F 切换全屏，G 打开回放库。当前选择、筛选条件与播放位置保存在浏览器地址中。
- 点击彩色轨道上的片段可跳至该事件的起点，拖动游标可连续定位。右侧显示当前轮次的完整上下文，高亮当前阶段。滚动执行记录会暂停自动跟随，点击「跟随」重新开启。
- 展开机器人调用的「参数与返回」查看参数、返回值和 SAM3、运动规划及实测日志。点击观测图可放大。在「执行记录」中查看启动和初始画面、各轮事件及最终结果。
- 拖动 EEF 三维图可旋转，点击样本点或曲线图可定位时间。「完整日志」支持切换文件、搜索内容和查看对应的原始条目。

## 数据与时间

将每次实验的目录放在仓库 `logs/` 下，刷新页面即可更新。服务只读取本地记录，不执行日志里的代码。日志包含模型交互、设备环境和实验画面，建议仅在本机使用。

| 来源 | 展示方式 |
| --- | --- |
| `video.json`、`rollout.mp4` | 双视角合成视频，按媒体时钟同步。若录像早于日志结束，保留最后一帧或展示带时间的后续相机快照。分片 MP4 正在写入时，只提供完整片段，刷新后加载新数据。 |
| `events.jsonl` | 按 `turn`、`call_id` 和调用次序关联事件，使用 `video_s` 定位。推理文本取自已记录的 `reply.reasoning`。逐字动画按模型请求耗时模拟，暂停时可阅读原文。缺失推理会明确标注。 |
| `cells.jsonl`、`pictures/`、`frames/` | 显示代码、输出、错误、执行步数、观测图和相机帧。根据 `look` 返回的相机顺序关联编号图像，保留已从最终对话中移除的图片。 |
| `states.jsonl`、`fr3_execution` 事件 | 位姿采样和动作目标采用基座坐标系。距离显示为毫米，角度误差为度。首个样本前预览初始值，其后显示最近实测值。虚线连接离散样本，无法推断采样间的真实路径。 |
| `result.json` | 完成标签来自模型报告。独立成功判定单独展示，缺失结果、中断和异常均保留。 |

时间统计中，工具调用包含感知和执行，三者存在重叠。请求往返耗时包含网络与排队时间。没有视频或没有推理回合的实验仍可浏览现有日志。

## 测试

在仓库根目录运行解析和 HTTP Range 单元测试。

```sh
python3 -m unittest discover -s visualization/tests
```

可选的浏览器测试使用 Node.js、Playwright 和本机 Chrome。启动默认端口的服务后，在能解析 `playwright` 模块的环境中运行以下命令。测试遍历本地回放，检查视频起播和逐轮推理、工具、机器人及图片展示。

```sh
node visualization/tests/browser.cjs
```

本地依赖位于 `vendor/`，包括 [Three.js 0.164.1](https://www.npmjs.com/package/three/v/0.164.1) 与 [Apache ECharts 5.6.0](https://www.npmjs.com/package/echarts/v/5.6.0)。各自的许可证与声明一并保留。

## 发布到 GitHub Pages

[在线回放](https://livioni.github.io/Fast-RUA/) · [Hugging Face 视频库](https://huggingface.co/datasets/HarrisonPENG/Fast-RUA-replays) · [页面源码](https://github.com/Livioni/Fast-RUA/tree/visualization/visualization)

个人 Fork `Livioni/Fast-RUA` 的 `visualization` 分支维护源码，`gh-pages` 分支根目录发布静态站点。官网和上游仓库独立运行。公开版通过相对路径读取 `data/episodes.json` 和各条记录的详情 JSON，按需加载观测图。视频从 Hugging Face 对应目录的 `rollout.mp4` 播放。站点无需 Python 服务或访问令牌。

### 新增回放

在源码分支将新的录制目录放到 `logs/`，保留仍需展示的既有目录。安装 FFmpeg（含 ffprobe），从仓库根目录导出到新目录。

```sh
build=$(mktemp -d)/replays
python3 visualization/export.py "$build"
echo "$build"
```

- `site/` 只包含前端、许可文件、脱敏后的 JSON 和展示所需的 JPEG 图片。保留九类日志视图及事件顺序。自动遮盖常见凭据、服务地址、设备序列号及绝对路径。发布前请人工检查新增日志、观测图和视频中是否仍有隐私信息。
- `dataset/` 保存按录制 ID 分组的 H.264 视频。导出器只取完整分片，重新封装以支持快速起播，不重新编码或修改原录像。可播放时长短于日志时，播放器会切换为相机快照和日志。首批数据中 `multistep2` 的视频可播放至 132 秒，记录延续至 174 秒。
- 通过 `python3 -m http.server 8081 --bind 127.0.0.1 --directory "$build/site"` 可在本机预览。静态预览也使用远程视频，因此新增视频需要先上传。

### 更新线上版本

在本机使用 `hf auth login` 和 `gh auth login` 登录有写入权限的账号。审核完导出内容后，在同一个终端依次运行以下命令。

```sh
hf upload HarrisonPENG/Fast-RUA-replays "$build/dataset" . --repo-type dataset --include '*/rollout.mp4'
sh visualization/publish.sh "$build/site"
```

发布脚本只更新个人 Fork 的 `gh-pages` 分支，使用普通推送保留历史。每次发布会用本次导出替换网站内容，未包含的旧回放会从页面移除。Hugging Face 上传命令保留未覆盖的已有文件。修改源码后另行提交到个人 Fork 的 `visualization` 分支。不要把 `logs/` 或导出的 MP4 提交到 GitHub。

GitHub Pages 构建完成后，使用带结尾斜杠的站点 URL 验证所有记录、日志、视频起播、进度跳转和逐轮交互。

```sh
node visualization/tests/browser.cjs https://livioni.github.io/Fast-RUA/
```
