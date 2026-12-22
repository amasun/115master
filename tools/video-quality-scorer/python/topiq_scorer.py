"""可选的深度学习无参考画质评估（NR-IQA）引擎：基于 pyiqa 的 TOPIQ-NR。

支持两种运行模式：
1. 单次模式（默认）：从 stdin 读一条 JSON，输出一条 JSON 后退出。
2. 常驻 worker 模式（--worker）：模型只加载一次，持续从 stdin 按行读取 JSONL 请求，
   每处理完一条向 stdout 刷出一行 JSONL 响应（用于批量扫描，消除每部 3–5 秒冷启动开销）。

输入 JSON：{"images": ["a.png", "b.png"], "metric": "topiq_nr"}
输出 JSON：{"scores": [..0-100..], "metric": "topiq_nr", "device": "cuda|cpu|mps"}
"""
import json
import sys


def select_device(torch):
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def score_images(metric, images):
    scores = []
    for path in images:
        value = metric(path)
        score = float(value.item() if hasattr(value, "item") else value)
        # pyiqa 的 NR 指标大多输出 0-1（越高越好），统一映射到 0-100
        scores.append(round(score * 100.0, 2) if score <= 1.5 else round(score, 2))
    return scores


def load_engine():
    try:
        import torch
        import pyiqa
    except ImportError as exc:  # pragma: no cover - 环境相关
        return None, None, f"missing dependency: {exc.name}. run: pip install -r python/requirements.txt"
    return torch, pyiqa, None


def run_worker() -> int:
    torch, pyiqa, err = load_engine()
    if err:
        print(json.dumps({"ready": False, "error": err}), flush=True)
        return 2

    device = select_device(torch)
    models = {}

    def get_metric(name: str):
        if name not in models:
            models[name] = pyiqa.create_metric(name, device=torch.device(device))
        return models[name]

    # 预加载默认 topiq_nr 模型后再发 ready，避免首部影片等待
    get_metric("topiq_nr")
    print(json.dumps({"ready": True, "device": device, "metric": "topiq_nr"}), flush=True)

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            payload = json.loads(line)
            req_id = payload.get("id")
            images = payload.get("images") or []
            metric_name = payload.get("metric") or "topiq_nr"
            if not images:
                resp = {"id": req_id, "scores": [], "metric": metric_name, "device": device}
            else:
                metric = get_metric(metric_name)
                with torch.no_grad():
                    scores = score_images(metric, images)
                resp = {"id": req_id, "scores": scores, "metric": metric_name, "device": device}
        except Exception as exc:  # pragma: no cover - 防单条异常拖垮常驻进程
            resp = {"id": req_id, "error": str(exc)}
        print(json.dumps(resp), flush=True)
    return 0


def run_once() -> int:
    payload = json.loads(sys.stdin.read() or "{}")
    images = payload.get("images") or []
    metric_name = payload.get("metric") or "topiq_nr"
    if not images:
        print(json.dumps({"scores": [], "metric": metric_name, "device": "none"}))
        return 0

    torch, pyiqa, err = load_engine()
    if err:
        print(json.dumps({"error": err}))
        return 2

    device = select_device(torch)
    metric = pyiqa.create_metric(metric_name, device=torch.device(device))
    with torch.no_grad():
        scores = score_images(metric, images)

    print(json.dumps({"scores": scores, "metric": metric_name, "device": device}))
    return 0


def main() -> int:
    if "--worker" in sys.argv[1:]:
        return run_worker()
    return run_once()


if __name__ == "__main__":
    sys.exit(main())
