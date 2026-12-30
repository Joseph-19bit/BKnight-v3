/** Trang công khai của bản đám mây. Mặc định máy ở nhà chỉ gửi lên là hệ thống có đang chạy không, không gửi vị trí. */
const byId = id => document.getElementById(id);
const labels = { scored: 'Mô hình thử nghiệm chưa thấy dấu hiệu nghi ngờ.', waiting: 'Mô hình thử nghiệm đang chờ đủ dữ liệu chuyển động.', unavailable: 'Mô hình thử nghiệm đang tắt. Phần báo tin chính không dùng mô hình này.', error: 'Mô hình thử nghiệm gặp lỗi. Phần báo tin chính không dùng mô hình này.' };

function render(live, stale, failed = false) {
  const online = !failed && !stale && Boolean(live);
  byId('connection').textContent = failed ? 'Không tải được dữ liệu' : online ? 'Radar đang hoạt động' : 'Radar đang không kết nối';
  byId('connection').classList.toggle('online', online);
  const scored = online && live.status === 'scored' && Number.isFinite(live.score) && live.score >= 0 && live.score <= 1;
  byId('score').textContent = scored ? live.score.toFixed(3) : '—';
  byId('meter').hidden = !scored;
  byId('meter').value = scored ? live.score : 0;
  const warning = scored && live.suspected === true;
  byId('assessment').classList.toggle('warning', warning);
  byId('assessment').textContent = warning ? 'Mô hình thử nghiệm đang nghi ngờ té ngã.' : online ? (labels[live.status] || 'Đang chờ dữ liệu.') : 'Chưa có dữ liệu mới.';
  byId('updated').textContent = live && Number.isFinite(live.receivedAt)
    ? 'Nhận lần cuối: ' + new Date(live.receivedAt).toLocaleString('vi-VN') : 'Chưa nhận dữ liệu.';
  const previous = live?.lastWarning;
  const hasWarning = previous && Number.isFinite(previous.tsMs) && previous.tsMs > 0 &&
    Number.isFinite(previous.score) && previous.score >= 0 && previous.score <= 1;
  byId('last-warning').hidden = !hasWarning;
  byId('last-warning-detail').textContent = hasWarning
    ? new Date(previous.tsMs).toLocaleString('vi-VN') + ', điểm ' + previous.score.toFixed(3) : '';
  const point = online && Number.isFinite(live.xMm) && Number.isFinite(live.yMm) &&
    Math.abs(live.xMm) <= 6000 && live.yMm >= 0 && live.yMm <= 6000;
  byId('target').setAttribute('visibility', point ? 'visible' : 'hidden');
  byId('position').hidden = !point;
  if (point) {
    byId('spot').setAttribute('cx', 300 + live.xMm / 20); byId('spot').setAttribute('cy', live.yMm / 10);
    byId('position').textContent = `Có người cách radar khoảng ${(live.yMm / 1000).toFixed(1).replace('.', ',')} mét.`;
  } else byId('position').textContent = '';
}

async function refresh() {
  try {
    const response = await fetch('/api/live', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error('Live data unavailable');
    const data = await response.json();
    if (!data.ok) throw new Error('Invalid response');
    render(data.live, data.stale);
  } catch { render(null, true, true); }
  finally { setTimeout(refresh, 5000); }
}
refresh();
