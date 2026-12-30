const { spawn } = require('node:child_process');
const readline = require('node:readline');

// Shadow scores never trigger care notifications.
class ModelShadow {
  constructor(python, script) {
    this.state = { status: 'loading' };
    this.active = false;
    this.resetAt = 0;
    this.scores = [];
    this.warnings = [];
    this.wasSuspected = false;
    this.child = spawn(python, ['-u', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    readline.createInterface({ input: this.child.stdout }).on('line', line => {
      try {
        this.receive(JSON.parse(line));
      } catch { this.state = { status: 'error' }; }
    });
    this.child.stderr.on('data', data => console.warn('Radar model:', String(data).slice(0, 500)));
    this.child.stdin.on('error', () => { this.state = { status: 'error' }; });
    this.child.on('error', () => { this.state = { status: 'unavailable' }; });
    this.child.on('exit', () => { this.state = { status: 'unavailable' }; });
  }
  receive(result) {
    if (result.status === 'ready') this.state = { status: 'waiting', threshold: result.threshold };
    else if (this.active && (!result.tsMs || result.tsMs >= this.resetAt)) {
      this.state = { ...result, threshold: this.state.threshold };
      if (result.status !== 'scored') return;
      this.scores.push({ tsMs: result.tsMs, score: result.score });
      this.scores = this.scores.filter(s => result.tsMs - s.tsMs <= 30000);
      if (result.suspected && !this.wasSuspected) {
        this.warnings.unshift({ tsMs: result.tsMs, score: result.score });
        this.warnings = this.warnings.slice(0, 20);
      }
      this.wasSuspected = result.suspected;
    }
  }
  feed(targets, tsMs) {
    if (!this.child.stdin.writable || this.child.stdin.writableLength > 4096) return;
    const valid = Array.isArray(targets) && targets.length === 1 &&
      [targets[0].x_mm, targets[0].y_mm, targets[0].speed_cms, tsMs].every(Number.isFinite);
    if (!valid) {
      if (this.active) {
        this.active = false;
        this.wasSuspected = false;
        this.resetAt = tsMs;
        this.state = { status: 'waiting', threshold: this.state.threshold };
        this.child.stdin.write('null\n');
      }
      return;
    }
    this.active = true;
    this.child.stdin.write(JSON.stringify([targets[0].x_mm, targets[0].y_mm, targets[0].speed_cms, tsMs]) + '\n');
  }
  snapshot() {
    const recent = this.scores.filter(s => Date.now() - s.tsMs <= 30000);
    return { ...this.state, peak30s: recent.length ? Math.max(...recent.map(s => s.score)) : null,
      warnings: this.warnings };
  }
  close() { this.child.kill(); }
}
module.exports = { ModelShadow };
