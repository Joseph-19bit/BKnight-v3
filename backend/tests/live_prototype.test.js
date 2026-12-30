const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FallStateMachine } = require('../engine/fall_fsm');
const { SLA_PRESETS } = require('../config/constants');
const { RadarRecording } = require('../bridge/recording');
const { previewAlert } = require('../bridge/preview');

test('bộ phát hiện cần bằng chứng chuyển động, và im lặng khi người đó đi lại được', () => {
  // y(t): 'still' đứng yên từ đầu, 'fall' ngã rồi nằm yên, 'moving' ngã rồi đứng dậy đi, 'lost' ngã rồi mất dấu.
  function run(kind) {
    const fsm = new FallStateMachine();
    for (let t = 0; t <= 20; t += 0.1) {
      let y = kind === 'still' ? 2 : t < 3 ? 1 + 0.25 * t : t < 3.6 ? 1.75 + 2.1 * (t - 3) : 3.0;
      if (kind === 'moving' && t > 5) y = 3 - 0.7 * Math.min(2.5, t - 5);
      const seen = kind === 'lost' ? t < 5.2 : kind === 'gone' ? t < 3.7 : true;
      const r = fsm.evaluate({ nowMs: 10000 + Math.round(t * 1000), detections: seen ? [{ x: 2 + 0.004 * Math.sin(t * 7), y, speedMps: 0 }] : [], sla: SLA_PRESETS.live });
      if (r.triggerAlert) return r.eventType;
    }
    return null;
  }
  assert.equal(run('fall'), 'FALL_OR_IMMOBILITY');
  assert.equal(run('still'), null);
  assert.equal(run('moving'), null);
  // THAY ĐỔI CÓ CHỦ ĐÍCH so với bản a44f241: ngã xong nằm yên thì LD2450 hay mất dấu, nên trường hợp này phải báo.
  assert.equal(run('lost'), 'TARGET_LOST_FALL');
  // Đi nhanh rồi mất dấu ngay, chưa hề thấy nằm lại: là đi ra khỏi tầm.
  assert.equal(run('gone'), null);
  assert.equal(previewAlert().alert, true);
});

test('recording requires consent and omits ambiguous target coordinates', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-test-'));
  const recording = new RadarRecording(dir);
  try {
    assert.throws(() => recording.start('walking', false));
    assert.throws(() => recording.start('fall', true));
    const { id } = recording.start('walking', true);
    recording.add('room-01', [{ x_mm: 1, y_mm: 2, speed_cms: 3 }]);
    recording.add('room-01', [{ x_mm: 1 }, { x_mm: 2 }]);
    assert.equal(recording.stop().last.samples, 2);
    const second = recording.start('fast_lower_mattress', true); assert.equal(second.trial, 1);
    recording.add('room-01', [], Date.now() + 9000, 'CONFIRMED_ALERT');
    assert.ok(recording.stop().results[1].alertAfterMs >= 8900); assert.equal(recording.status().results[0].alertAfterMs, null);
    const rows = fs.readFileSync(path.join(dir, id), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows[0].label, 'walking');
    assert.equal(rows[2].ambiguous, true);
    assert.deepEqual(rows[2].targets, []);
    // Bản 3.0: mọi người trong phòng cùng đồng ý thì giữ tọa độ nhiều người để phân tích lại được.
    const both = recording.start('two_people', true, { everyone: true, roomId: 'room-01' });
    recording.add('room-02', [{ x_mm: 9 }]); recording.add('room-01', [{ x_mm: 1 }, { x_mm: 2 }]); recording.stop();
    const kept = fs.readFileSync(path.join(dir, both.id), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(kept[0].everyone_consented, true); assert.equal(kept.length, 3); assert.equal(kept[1].targets.length, 2);
  } finally {
    recording.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
