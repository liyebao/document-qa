# 个人知识库问答系统

把 PDF、Word、网页等资料放进去，用中文提问。系统从资料里找依据回答，句末的 `[1]` 可以点开原文对应页；资料里没有答案时会直接说"当前资料无法确认"。

本地单用户，不需要注册登录。

## 准备工具

下面的命令以 Windows PowerShell 为例；macOS / Linux 把 `python` 换成 `python3`、`Copy-Item` 换成 `cp`，虚拟环境路径换成 `.venv/bin/...`。Linux 使用 Docker Engine + Compose 插件，不需要 Docker Desktop。

先确认本机版本：

```powershell
python --version
node --version
npm --version

# Docker 方式
docker --version
docker compose version

# 仅无 Docker、且使用本机 PostgreSQL 时需要
psql --version
```

| 工具 | 版本 | 用途 | 什么时候需要 |
|---|---|---|---|
| Python | 3.12 | 后端、数据库迁移、评测脚本 | 必须 |
| Node.js / npm | Node 20+、npm 10+ | 前端构建与开发服务器 | 必须 |
| PostgreSQL + pgvector | PostgreSQL 16、pgvector 0.8+ | 数据库与向量检索 | 必须；Docker 方式由镜像提供 |
| Docker Desktop / Docker Engine + Compose | 当前稳定版 | 一键启动数据库、后端、前端 | 使用 Docker 方式时 |
| `psql` | 随 PostgreSQL 安装 | 初始化本机数据库、执行 SQL | 无 Docker 且使用本机 PostgreSQL 时 |
| Git | 较新版本即可 | 拉取代码 | 可选 |
| Ollama | 当前稳定版 | 本地 Embedding / 对话模型 | 可选；使用云端模型时不需要 |

- Windows / macOS 使用 Docker 方式：安装 Docker Desktop，确保 `docker compose version` 有输出；Linux 安装 Docker Engine 和 Compose 插件。
- 没有 Docker：必须准备本机 PostgreSQL 16 + pgvector，或支持 pgvector 的云数据库；不需要安装 Docker Desktop，但需要 `psql` 或云数据库控制台。
- 不用本机模型就不用装 Ollama，OpenAI、DeepSeek、百炼等云端服务填 API Key 即可。
- 数据库不能换成 SQLite 或 MySQL，检索依赖 pgvector 的 `vector` 类型和 HNSW 索引。

安装入口：

- Python：<https://www.python.org/downloads/>
- Node.js：<https://nodejs.org/>
- Docker Desktop：<https://www.docker.com/products/docker-desktop/>
- PostgreSQL：<https://www.postgresql.org/download/>
- pgvector：<https://github.com/pgvector/pgvector>
- Ollama：<https://ollama.com/download>

## 快速开始

下面先按 Docker 方式启动；没有 Docker 的直接看第 5 步。

### 1. 准备配置

先解压项目压缩包，或 `git clone` 仓库，然后在终端进入项目根目录。根目录里应能看到 `README.md`、`docker-compose.yml`、`backend/`、`frontend/`。后续命令都在这个目录执行。

**① 复制配置模板**

Windows PowerShell：

```powershell
Copy-Item .env.example .env
```

macOS / Linux：

```bash
cp .env.example .env
```

**② 生成一串随机密钥**

这不是模型 API Key，而是本地用来加密模型 Key 的主密钥，只生成一次。Python 是必须安装的工具。

Windows PowerShell：

```powershell
python -c "import base64,os;print(base64.urlsafe_b64encode(os.urandom(32)).decode())"
```

macOS / Linux：

```bash
python3 -c "import base64,os;print(base64.urlsafe_b64encode(os.urandom(32)).decode())"
```

命令会输出一行随机字符串，例如：

```text
5Kf3vT8pQz...（实际是一整行，约 44 个字符）
```

选中这一整行复制。

Windows 下如果提示 `python 不是内部或外部命令`，说明 Python 还没加入 PATH，可以先用 PowerShell 备用命令生成：

```powershell
[Convert]::ToBase64String([byte[]](1..32 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 }))
```

**③ 打开 `.env`，粘贴到等号后面**

用任意文本编辑器打开项目根目录的 `.env`。Windows 可以执行 `notepad .env`，macOS / Linux 可以用 `nano .env` 或 VS Code。

找到这一行：

```dotenv
CREDENTIAL_ENCRYPTION_KEY=
```

把刚才复制的随机字符串直接粘贴到 `=` 后面，变成：

```dotenv
CREDENTIAL_ENCRYPTION_KEY=5Kf3vT8pQz...（这里替换成你命令输出的内容）
```

不要保留“下面命令生成的结果”这几个字，也不要加引号、空格或尖括号。`CREDENTIAL_ENCRYPTION_KEY_VERSION=1` 保持默认即可。

**④ 保存并关闭 `.env`**

### 2. 启动

```powershell
docker compose up --build
```

第一次要下载镜像，等几分钟。看到 `healthy` 即可。

### 3. 打开页面

浏览器访问 `http://127.0.0.1:5173`。

> 只在本机使用。系统没有登录校验，不要把端口暴露到公网。

### 4. 配置模型

左侧 **模型服务** → 选服务商 → 填 API Key → 角色选 **两者** → 保存 → 测试连接。

用本地 Ollama 时不用填 Key。测试连接会消耗少量额度，属正常。

### 5. 没有 Docker 时

没有 Docker 也能完整运行。Docker 在这里主要提供 PostgreSQL 16 + pgvector，前端和后端本来就是本机进程。

先准备数据库，任选一种：

- **云数据库**：Neon、Supabase、阿里云 RDS PostgreSQL 等，必须支持 pgvector；把 `.env` 里的 `DATABASE_URL` 改成对应连接串。
- **Windows 本机**：安装 PostgreSQL 16 和 pgvector，然后执行 `psql -U postgres -f backend\scripts\init_local_db.sql`。
- **WSL2 只跑数据库**：在 Ubuntu 里安装 `postgresql-16` 和 `postgresql-16-pgvector`，前后端仍留在 Windows。

详细安装步骤（包括 Windows 编译 pgvector）见 [无 Docker 运行](docs/deployment.md#5-无-docker-运行)。不能换成 SQLite 或 MySQL，检索依赖 pgvector 的 `vector` 类型和 HNSW 索引。

然后启动后端。Windows PowerShell：

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

macOS / Linux：

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

再开一个终端启动前端：

```powershell
cd frontend
npm install

# 第一次运行、且没有 .env.local 时复制模板
# Windows:
Copy-Item .env.example .env.local
# macOS / Linux:
# cp .env.example .env.local

npm run dev
```

确认 `frontend/.env.local` 里的代理指向本机后端：

```dotenv
VITE_PROXY_TARGET=http://127.0.0.1:8000
```

如果这个文件已存在且指向 `8002`，改成 `8000` 再启动（`8002` 是 Docker Compose 的后端端口）。

访问 `http://127.0.0.1:5173`。默认 `INGESTION_MODE=inline`，不需要额外 worker；如果改成 `worker`，另开一个终端在 `backend` 目录运行：

```powershell
# Windows
.\.venv\Scripts\python -m app.worker

# macOS / Linux（已激活虚拟环境）
# python -m app.worker
```

## 怎么用

1. **新建资料集**：首页点「新建资料集」，按主题建（一个主题一个，检索更准）
2. **上传文件**：进资料集点「上传」，等状态从"处理中"变成"就绪"
3. **提问**：新建会话，输入问题

回答里要注意两处：

- 句末的 `[1]` 是引用编号，**点它会打开原文对应页**
- 下方"引用来源"可展开看前后文，核对依据

想缩小范围就点输入框上方的「整个资料集」，勾选指定文件。

## 支持的文件

**文档**：pdf、docx、doc、md、markdown、txt、epub
**表格**：xlsx、xls、csv
**演示**：pptx、ppt
**网页**：html、htm
**图片**：png、jpg、jpeg、webp、gif、tiff、bmp

几个限制：

- 图片**没有 OCR**，只记录尺寸格式，图里的字搜不到
- 扫描版 PDF 需要自带文字层，否则解析失败
- `.doc` 需 Word 97+，`.xls` 需 Excel 97–2003

## 常见问题

| 现象 | 解决 |
|---|---|
| `Port 5173 is already in use` | 已有一个前端在跑。关掉多余的 `npm run dev`，或改用下面的开发方式，不要同时开 |
| 页面能开但提示"网络异常" | 开发模式下代理指错端口，见下方第 2 条 |
| 后端起不来报密钥错误 | `.env` 里 `CREDENTIAL_ENCRYPTION_KEY` 未填，或不是 base64 编码的 32 字节密钥 |
| 测试连接失败 | Key 错误或额度用完；429 会自动重试 2 次 |
| 上传后一直"处理中" | 点该行「重试」；或在 `.env` 设 `INGESTION_MODE=worker` |
| 上传失败 | 展开看原因：加密文件、扫描件、格式不支持（改了后缀的文件会被拒） |

## 改代码时

Docker 只跑数据库和后端，前端本地启动以支持热更新：

```powershell
docker compose up -d db backend

cd frontend
Copy-Item .env.example .env.local
```

把 `.env.local` 里的代理改成容器端口：

```dotenv
VITE_PROXY_TARGET=http://127.0.0.1:8002
```

```powershell
npm install
npm run dev
```

**两种方式只能选一种**，否则 5173 端口冲突。

## 测试

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest tests/unit -q

cd frontend
npm run lint; npm test; npm run build
```

集成测试需要独立测试库（会重建表结构，别指向自己的资料库）：

```powershell
$env:TEST_DATABASE_URL = "postgresql+psycopg://qa:qa@localhost:5432/document_qa_test"
.\.venv\Scripts\python.exe -m pytest tests/integration -q
```

## 调整检索策略

`.env` 里有几个实验开关，改完重启后端才生效：

```dotenv
RETRIEVAL_MODE=hybrid      # vector / keyword / hybrid
RERANK_STRATEGY=auto       # auto / off / llm
DIVERSITY_ENABLED=true     # MMR 多样性排序
EVIDENCE_EXPANSION_ROUNDS=1
```

对照实验的跑法与指标见 [评测说明](docs/evaluation.md)。

## 技术栈

前端 React 18 + TypeScript + Tailwind；后端 FastAPI + SQLAlchemy；数据库 PostgreSQL 16 + pgvector；检索为向量召回 + jieba BM25，经 RRF 融合后可选重排。

```text
backend/app/     FastAPI 应用
backend/tests/   单元与集成测试
frontend/src/    React 页面与组件
evaluation/      评测脚本与数据
docs/            需求、设计、API、部署文档
storage/         上传原件（不提交）
```

## 把项目交给别人时

只复制源码、配置模板和文档，不要带本机运行产物：

- 不要打包 `.env`、`frontend/.env.local`、`secrets/`
- 不要打包 `storage/uploads/`、`logs/`，除非明确要连历史资料一起交接
- 不要打包 `backend/.venv/`、`frontend/node_modules/`、`frontend/dist/`、各种缓存和 `*.log`
- 对方按「快速开始」自己生成 `.env` 和 `CREDENTIAL_ENCRYPTION_KEY`，不要共用你的密钥
- 如果要迁移已有资料，数据库备份和 `storage/uploads/` 必须一起提供；只给其中一份会导致文件或记录对不上

`.env.example` 必须保留，它是对方的配置模板。

## 文档

[产品需求](docs/PRD.md) · [系统设计](docs/system-design.md) · [API 契约](docs/api.md) · [评测说明](docs/evaluation.md) · [部署说明](docs/deployment.md) · [目录规范](docs/project-structure.md)
