"""Local shadow inference for the downloaded LD2450 model."""
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1] / '.local/external/ld2450-radar-toolkit'
sys.path.insert(0, str(root))
import torch
from app.ml.comparison_features import WindowBuffer
from app.ml.comparison_models import ArtifactModel

torch.set_num_threads(1)
model = ArtifactModel(root / 'app/ml/comparison_weights/20261023_130253_sessions/lstm')
window = WindowBuffer()
print(json.dumps({'status': 'ready', 'threshold': model.info['threshold']}), flush=True)
for line in sys.stdin:
    try:
        frame = json.loads(line)
        if frame is None:
            window.reset()
            print(json.dumps({'status': 'waiting'}), flush=True)
            continue
        x, y, speed_cms, ts_ms = frame
        features = window.push(ts_ms / 1000, x, y, speed_cms * 10)
        if features is not None:
            score = float(model.predict(features[None])[0])
            print(json.dumps({'status': 'scored', 'score': score,
                              'xMm': x, 'yMm': y, 'speedCms': speed_cms,
                              'suspected': score >= model.info['threshold'], 'tsMs': ts_ms}), flush=True)
    except (ValueError, TypeError, OverflowError) as error:
        print(json.dumps({'status': 'error', 'message': str(error)}), flush=True)
