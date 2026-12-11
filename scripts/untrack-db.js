/* ===== Ngừng theo dõi file DB SQLite trong git (file trên máy vẫn giữ nguyên) =====
 *  Chạy:  npm run untrack-db
 *  Việc làm:
 *   1) Sao lưu db/stem_lab.db sang db/backups/truoc-untrack-<thời gian>.db  (db/backups đã nằm trong .gitignore)
 *   2) git rm --cached  → bỏ file DB (và -wal/-shm nếu có) khỏi git, KHÔNG xóa file thật
 *   3) Đảm bảo .gitignore có các dòng *.db ...
 *  Sau đó tự commit và push:  git commit -m "Ngừng theo dõi file DB SQLite" && git push
 *  Lưu ý cho máy khác: khi pull commit này, git sẽ xóa file DB trên máy họ → họ phải sao lưu DB trước khi pull. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const ROOT = path.resolve(__dirname, '..');

try { git('rev-parse', '--is-inside-work-tree'); } catch { console.error('Thư mục này không phải kho git.'); process.exit(1); }

const dbFile = process.env.STEM_DB_PATH ? path.resolve(process.env.STEM_DB_PATH) : path.join(ROOT, 'db', 'stem_lab.db');
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const candidates = [dbFile, dbFile + '-wal', dbFile + '-shm', dbFile + '-journal'].filter((f) => !path.relative(ROOT, f).startsWith('..'));
const tracked = candidates.filter((f) => git('ls-files', '--', rel(f)) !== '');

// 1) Sao lưu
if (fs.existsSync(dbFile)) {
    const dir = path.join(ROOT, 'db', 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const copy = path.join(dir, `truoc-untrack-${stamp}.db`);
    fs.copyFileSync(dbFile, copy);
    console.log('Đã sao lưu DB:', rel(copy));
} else {
    console.log('Chưa thấy file DB tại', rel(dbFile), '(bỏ qua bước sao lưu).');
}

// 2) Bỏ khỏi git nhưng giữ file thật
if (tracked.length) {
    git('rm', '--cached', '--', ...tracked.map(rel));
    console.log('Đã ngừng theo dõi:', tracked.map(rel).join(', '));
} else {
    console.log('File DB hiện không bị git theo dõi, không cần gỡ.');
}

// 3) .gitignore
const giPath = path.join(ROOT, '.gitignore');
const gi = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8') : '';
const missing = ['*.db', '*.db-wal', '*.db-shm', '*.db-journal'].filter((l) => !gi.split(/\r?\n/).includes(l));
if (missing.length) {
    fs.appendFileSync(giPath, (gi && !gi.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n');
    console.log('Đã thêm vào .gitignore:', missing.join(' '));
}
git('add', '.gitignore');

console.log('\nXong. Bước tiếp theo:\n  git commit -m "Ngừng theo dõi file DB SQLite"\n  git push');
