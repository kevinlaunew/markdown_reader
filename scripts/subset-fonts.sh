#!/usr/bin/env bash
# 重新生成 PDF 导出用的中文字体子集（需要：pip install fonttools brotli）
# 用法：bash scripts/subset-fonts.sh <NotoSansSC-Regular.ttf> <NotoSansSC-Bold.ttf> <JetBrainsMono-Regular.ttf>
set -euo pipefail
REGULAR="${1:?需要 NotoSansSC-Regular.ttf 路径}"
BOLD="${2:?需要 NotoSansSC-Bold.ttf 路径}"
MONO="${3:?需要 JetBrainsMono-Regular.ttf 路径}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/src/assets/fonts"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

python3 - "$TMP/unicodes.txt" <<'PY'
import sys
cps = set(range(0x20, 0x7F))
cps.update(range(0xA0, 0x100))
cps.update(range(0x2000, 0x2070))
cps.update(range(0x2190, 0x2300))
cps.update(range(0x2460, 0x24FF))
cps.update(range(0x3000, 0x3040))
cps.update(range(0xFF00, 0xFFF0))
for hi in range(0xA1, 0xF8):
    for lo in range(0xA1, 0xFF):
        try:
            cps.add(ord(bytes([hi, lo]).decode('gb2312')))
        except Exception:
            pass
for ch in '·—…“”‘’℃℉№°′″≈≠≤≥×÷±√∞→←↑↓★☆●○■□▲△▼▽':
    cps.add(ord(ch))
with open(sys.argv[1], 'w') as f:
    f.write('\n'.join(f'U+{c:04X}' for c in sorted(cps)))
PY

pyftsubset "$REGULAR" --unicodes-file="$TMP/unicodes.txt" --output-file="$OUT/NotoSansSC-Regular.ttf" --no-hinting
pyftsubset "$BOLD" --unicodes-file="$TMP/unicodes.txt" --output-file="$OUT/NotoSansSC-Bold.ttf" --no-hinting
cp "$MONO" "$OUT/JetBrainsMono-Regular.ttf"
ls -lh "$OUT"
