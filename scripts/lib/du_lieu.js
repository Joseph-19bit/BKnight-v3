/** Hai cơ sở dữ liệu của BKnight: nhà thật và bản trình diễn. */
const path = require('node:path'), fs = require('node:fs'), { LOCAL_DIR, ROOT } = require('../../backend/config/secrets');
const TEP = [{ ten: 'nhà thật', tep: path.join(LOCAL_DIR, 'radar-live-prototype.db') }, { ten: 'bản trình diễn', tep: path.join(ROOT, 'database', 'data', 'radar_demo.db') }];
module.exports = { TEP, coSan: () => TEP.filter(t => fs.existsSync(t.tep)) };
