"""可选的深度学习无参考画质评估（NR-IQA）引擎：基于 pyiqa 的 TOPIQ-NR。

输入（stdin，JSON）：{"images": ["a.png", "b.png"], "metric": "topiq_nr"}
输出（stdout 最后一行，JSON）：{"scores": [..0-100..], "metric": "topiq_nr", "device": "cuda|cpu|mps"}

安装：pip install -r python/requirements.txt（建议在带 NVIDIA GPU 的机器上运行）。
"""
import json
import sys


def main() -> int:
    payload = json.loads(sys.stdin.read() or "{}")
    images = payload.get("images") or []
    metric_name = payload.get("metric") or "topiq_nr"
    if not images:
        print(json.dumps({"scores": [], "metric": metric_name, "device": "none"}))
        return 0

    try:
        import torch
        import pyiqa
    except ImportError as exc:  # pragma: no cover - 环境相关
        print(json.dumps({"error": f"missing dependency: {exc.name}. run: pip install -r python/requirements.txt"}))
        return 2

    if torch.cuda.is_available():
        device = "cuda"
    elif getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        device = "mps"
    else:
        device = "cpu"

    metric = pyiqa.create_metric(metric_name, device=torch.device(device))
    scores = []
    for path in images:
        value = metric(path)
        score = float(value.item() if hasattr(value, "item") else value)
        # pyiqa 的 NR 指标大多输出 0-1（越高越好），统一映射到 0-100
        scores.append(round(score * 100.0, 2) if score <= 1.5 else round(score, 2))

    print(json.dumps({"scores": scores, "metric": metric_name, "device": device}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
