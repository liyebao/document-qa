"""回归问答集：按固定问题检查回答是否包含关键事实。

用法（后端已启动）：
    backend\\.venv\\Scripts\\python.exe evaluation\\run_regression.py \\
        --base-url http://127.0.0.1:8002

题集在 regression_qa.jsonl，每行一个用例：
    collection  资料集名称（按名称匹配，找不到则跳过）
    question    提问
    must        必须出现的片段（全部满足）
    must_any    至少出现其中一个
    must_not    不允许出现的片段
"""

import argparse
import json
import sys
from pathlib import Path

import httpx

DATASET = Path(__file__).with_name("regression_qa.jsonl")


def load_cases() -> list[dict]:
    return [
        json.loads(line)
        for line in DATASET.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def check(answer: str, case: dict) -> list[str]:
    problems = []
    for text in case.get("must", []):
        if text not in answer:
            problems.append(f"缺少「{text}」")
    options = case.get("must_any")
    if options and not any(option in answer for option in options):
        problems.append(f"缺少任一：{options}")
    for text in case.get("must_not", []):
        if text in answer:
            problems.append(f"不该出现「{text}」")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8002")
    parser.add_argument("--filter", default="", help="只跑问题包含该关键字")
    args = parser.parse_args()

    cases = [case for case in load_cases() if args.filter in case["question"]]
    if not cases:
        print("没有匹配的回归题，未执行测试")
        return 2
    response = httpx.get(f"{args.base_url}/api/collections", timeout=30)
    response.raise_for_status()
    collections = {item["name"]: item["id"] for item in response.json()}
    failed = skipped = 0
    conversations: dict[str, str] = {}
    for case in cases:
        collection_id = collections.get(case["collection"])
        if not collection_id:
            skipped += 1
            print(f"SKIP  {case['question']}（资料集 {case['collection']} 不存在）")
            continue
        try:
            if collection_id not in conversations:
                response = httpx.post(
                    f"{args.base_url}/api/collections/{collection_id}/conversations",
                    json={},
                    timeout=30,
                )
                response.raise_for_status()
                conversations[collection_id] = response.json()["id"]
            conversation_id = conversations[collection_id]
            response = httpx.post(
                f"{args.base_url}/api/conversations/{conversation_id}/messages",
                json={"content": case["question"]},
                timeout=300,
            )
            response.raise_for_status()
            message = response.json()["assistant_message"]
            answer = message["content"]
            if message.get("status") == "failed" or not answer.strip():
                raise ValueError("回答失败或为空")
        except Exception as error:  # noqa: BLE001
            print(f"ERROR {case['question']}：{error}")
            failed += 1
            continue
        problems = check(answer, case)
        if problems:
            failed += 1
            print(f"FAIL  {case['question']} → {'；'.join(problems)}")
            print(f"      {answer[:160].replace(chr(10), ' ')}")
        else:
            print(f"PASS  {case['question']}")
    print(f"\n执行 {len(cases) - skipped} 条，跳过 {skipped} 条，失败 {failed} 条")
    if failed:
        return 1
    return 2 if skipped else 0


if __name__ == "__main__":
    sys.exit(main())
