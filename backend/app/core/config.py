"""运行配置：从环境变量读取检索、模型与部署参数。"""

import base64
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# 宿主机结构是 <项目>/backend/app/core/config.py，项目根在 parents[3]；
# 容器里是 /app/app/core/config.py，没有 backend 这一层，parents[3] 会落到 /，
# 使 storage/uploads 这类相对路径解析到容器内非挂载区——重启后文件全部丢失。
_BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = (
    _BACKEND_ROOT.parent if _BACKEND_ROOT.name == "backend" else _BACKEND_ROOT
)


class Settings(BaseSettings):
    """后端运行时配置，全部来自环境变量或仓库根目录的 .env。"""

    model_config = SettingsConfigDict(
        env_file=(".env", str(PROJECT_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "个人知识库问答助手"
    database_url: str = "postgresql+psycopg://qa:qa@localhost:5432/document_qa"

    credential_encryption_key: str = ""
    credential_encryption_key_version: int = 1

    # 单进程内存限流，按用户计数；设为 0 可关闭。
    rate_limit_ask_per_minute: int = 30
    rate_limit_upload_per_minute: int = 30
    rate_limit_reindex_per_minute: int = 3
    # 模型配置写入会触发真实计费调用（连接测试），单独限流，避免脚本刷爆。
    rate_limit_settings_per_minute: int = 30

    upload_dir: Path = PROJECT_ROOT / "storage" / "uploads"
    # 检索轨迹等日志的落盘目录；容器内用 LOG_DIR=/app/logs。
    log_dir: Path = PROJECT_ROOT / "logs"
    max_upload_mb: int = 100

    # 本地 Ollama 的 OpenAI 兼容地址；Docker 部署时设为
    # http://host.docker.internal:11434/v1，本地开发保持 localhost。
    ollama_base_url: str = "http://localhost:11434/v1"

    # inline：上传请求内用后台任务处理；worker：写入 processing_jobs 由独立进程消费。
    ingestion_mode: Literal["inline", "worker"] = "inline"
    worker_poll_seconds: float = 2.0
    worker_lock_timeout_seconds: int = 600
    job_max_attempts: int = 3
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # 主密钥可以写在环境变量里，也可以放在这个文件里（一行 44 字符的 base64）。
    # 放在文件里是为了让「每次起容器先导出环境变量」这一步消失：`.env` 一旦被
    # 覆盖成占位值，容器就会在启动阶段直接抛错。
    credential_encryption_key_file: Path = PROJECT_ROOT / "secrets" / "credential_key"

    retrieval_candidates: int = 20
    retrieval_top_k: int = 5
    # 向量召回的最低余弦相似度（1 - cosine_distance）；低于该值的片段直接丢弃，
    # 避免"库里没有也在硬答"。本机 bge-m3 实测：库内问题 0.52–0.70，库外问题
    # 0.38–0.48，所以默认取 0.45；换成别的 embedding 模型需要重新标定。
    retrieval_min_score: float = 0.45
    # 文档级收口：某文档的最高向量相似度比本轮最好的文档低出这个余量，就整篇
    # 不参与证据（词面命中常把无关文档拖进来）。0 表示关闭。
    evidence_document_margin: float = 0.10
    # 邻块补上下文（Small-to-Big）：检索用片段、生成用更大的上下文。
    # 命中后把同标题路径下的前后相邻片段补进回答上下文，避免「表头一块、
    # 表体另一块」「下列情形之一：」没有分项这类跨边界内容被拆开解释。
    # 窗口按片段序号查询，不依赖重新入库，旧索引同样生效。
    # 代价是上下文变长，用单条与总量两道字数预算约束；总预算用尽后不再补。
    neighbor_context_enabled: bool = True
    neighbor_context_chars: int = 400
    neighbor_context_total_chars: int = 1200
    neighbor_context_span: int = 2
    rrf_k: int = 60
    # 召回组合：hybrid=向量+关键词后 RRF 融合；vector / keyword 用于消融对照实验。
    retrieval_mode: Literal["hybrid", "vector", "keyword"] = "hybrid"
    # RRF 之后进入重排的候选数量；未配置重排模型时该参数不生效。
    rerank_candidates: int = 15
    # 重排策略：auto=配置了 rerank 模型才重排；off=关闭（消融对照基线）；
    # llm=用回答模型做二元证据判证，不依赖 rerank 服务商。
    rerank_strategy: Literal["auto", "off", "llm"] = "auto"
    # 多样性排序：MMR 抑制同一文件的相邻片段占满上下文，余量按分数回补。
    diversity_enabled: bool = True
    mmr_lambda: float = 0.7
    mmr_max_per_document: int = 2
    # 证据驱动扩展：从已命中片段抽取术语再检索，弥补问题与原文用词不一致的漏召回。
    evidence_expansion_rounds: int = 1
    evidence_expansion_terms: int = 2
    # 按编号补全：问题点名条/章/节时补齐缺失原文，并接上被分页切开的后续片段。
    # 关掉后可做「不做结构补全」的对照实验。
    reference_fill_enabled: bool = True
    reference_fill_max_chunks: int = 10
    reference_fill_max_chars: int = 8000
    reference_fill_continuation_span: int = 1
    # 问法归一化：同一子问题额外补一条标准问法，降低同义改写带来的召回漂移。
    query_variants_enabled: bool = True
    query_variants_max: int = 1
    # 计数/全量类问题的全文补证预算，与按编号补全分开配置。
    full_scan_max_chunks: int = 60
    full_scan_max_chars: int = 24000
    agent_max_tool_rounds: int = 3
    agent_max_tool_calls: int = 6
    # 简单事实问题的检索上限：一次检索能答就够，多轮只是白等模型。
    agent_simple_max_tool_rounds: int = 1
    agent_simple_max_tool_calls: int = 2

    chunk_target_tokens: int = 800
    chunk_min_tokens: int = 600
    chunk_overlap_tokens: int = 80
    # 「标题变化就切块」的门槛：缓冲区攒到这个 token 数才允许在小节边界断开。
    # 太大（600/800）会把短小节并进上一节，引用只能定位到粗粒度章节；
    # 太小（0）会把每个小标题切成碎块，检索上下文不足。120 需由评测集复核。
    chunk_heading_split_tokens: int = 120

    # 不超过这个字数的问题（「七步」「7部」）不做多路改写，只按原样检索。
    # 4 是经验值：评测集跑起来之后应当按「短查询召回率 vs 改写误召回」重新标定。
    short_query_chars: int = 4

    # 本地 Ollama 首次加载模型可能超过 60 秒，默认给足时间。
    model_http_timeout: float = 180.0
    # 只对 429/5xx 与连接层异常重试；免费额度常见的瞬时限流不必整单失败。
    model_max_retries: int = 2
    embedding_batch_size: int = 16

    @field_validator("upload_dir")
    @classmethod
    def _resolve_upload_dir(cls, value: Path) -> Path:
        if not value.is_absolute():
            value = PROJECT_ROOT / value
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    def _key_from_file(self) -> str:
        """读 KEY_FILE 内容；文件不存在或读不了就返回空串，由调用方决定报错。"""
        if not self.credential_encryption_key_file.is_file():
            return ""
        try:
            return self.credential_encryption_key_file.read_text(encoding="utf-8").strip()
        except OSError:
            return ""

    def resolve_credential_key(self) -> str:
        """按「环境变量优先、密钥文件兜底」取主密钥。

        `.env` 里的占位值（长度不对）不会直接让进程起不来：只要
        `secrets/credential_key` 里有一把合法密钥就继续，日志里说明来源，
        这样容器重建、换终端、换 IDE 都不需要先手工导出一个环境变量。
        """
        import logging

        candidates = (
            ("环境变量", self.credential_encryption_key),
            ("密钥文件", self._key_from_file()),
        )
        for source, raw in candidates:
            raw = (raw or "").strip()
            if not raw:
                continue
            try:
                key = base64.urlsafe_b64decode(raw)
            except Exception:  # noqa: BLE001  非 base64 直接跳到下一个来源
                continue
            if len(key) == 32:
                if source == "密钥文件":
                    logging.getLogger(__name__).warning(
                        "CREDENTIAL_ENCRYPTION_KEY 来自密钥文件 %s（环境变量值不可用）",
                        self.credential_encryption_key_file,
                    )
                return raw
        raise RuntimeError(
            "CREDENTIAL_ENCRYPTION_KEY 缺失或格式不对：请把 44 字符的 base64 密钥写入 "
            f"{self.credential_encryption_key_file}（一行），或设置同名环境变量"
        )

    def validate_runtime_secrets(self) -> None:
        """启动时检查关键密钥，缺失时直接失败，避免带病运行。"""
        self.resolve_credential_key()


@lru_cache
def get_settings() -> Settings:
    return Settings()
