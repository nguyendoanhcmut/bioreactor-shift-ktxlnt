# Ca Trực Bể Sinh Học (`bioreactor-shift`)

Game mô phỏng vận hành Cụm Sinh học Hiếu khí & Khử Nitơ (Kỹ thuật Xử lý Nước thải — Ch05–Ch07 HCMUT).

## Chạy cục bộ (Local Server)

Từ thư mục gốc `game-anything`:

```bash
npx http-server games/bioreactor-shift -p 8080 -c-1
```

Mở trình duyệt tại `http://localhost:8080/game/index.html` (hỗ trợ desktop 1280×800 và điện thoại 390×844).

## Chạy kiểm thử đơn vị (Unit Tests)

```bash
node --test games/bioreactor-shift/game/rules.test.mjs
```

## Kiểm định Game-Anything (`ga`)

```bash
node harness/cli/ga.mjs spec-check games/bioreactor-shift --lint
node harness/cli/ga.mjs content check games/bioreactor-shift
node harness/cli/ga.mjs validate games/bioreactor-shift
node harness/cli/ga.mjs verify games/bioreactor-shift
```
