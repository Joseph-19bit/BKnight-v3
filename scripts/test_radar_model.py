"""Replay held-out recordings through the same local shadow worker."""
import csv
import json
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
source = root / '.local/external/ld2450-radar-toolkit'
split = json.loads((source / 'app/ml/comparison_weights/20261023_130253_sessions/split.json').read_text())
paths = [source / 'data/raw_sessions' / name for name, part in split['session_assignments'].items() if part == 'test']
worker = subprocess.Popen([sys.executable, '-u', str(root / 'scripts/radar_model_worker.py')],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
try:
    inputs, labels = [], {}
    offset = 0
    for path in paths:
        inputs.append('null')
        with path.open(encoding='utf-8-sig', newline='') as handle:
            rows = list(csv.DictReader(handle))
        if not rows:
            continue
        start = float(rows[0]['timestamp'])
        for row in rows:
            if row['status'] != 'Active':
                continue
            ms = round((float(row['timestamp']) - start) * 1000) + offset
            labels[ms] = row['action_label'].startswith('6:')
            inputs.append(json.dumps([float(row['x_mm']), float(row['y_mm']), float(row['speed_mms']) / 10, ms]))
        offset += round((float(rows[-1]['timestamp']) - start) * 1000) + 10000
    output, _ = worker.communicate('\n'.join(inputs) + '\n', timeout=180)
    if worker.returncode:
        raise RuntimeError('Worker failed')
    results = [json.loads(line) for line in output.splitlines()]
    scored = [r for r in results if r['status'] == 'scored']
    assert scored, 'No model windows scored'
    counts = {'TP': 0, 'FP': 0, 'TN': 0, 'FN': 0}
    for r in scored:
        truth = labels[r['tsMs']]
        counts[('TP' if truth else 'FP') if r['suspected'] else ('FN' if truth else 'TN')] += 1
    print(json.dumps({'sessions': len(paths), 'scored_windows': len(scored), **counts}))
finally:
    if worker.poll() is None:
        worker.kill()
